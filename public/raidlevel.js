'use strict';
// The PMC level after a raid: the app takes a picture of the game's end-of-raid screen, this reads the level off it,
// and lib/raidlevel.js decides whether it counts. Also the lines about it in Settings.

// ---------------------------------------------------------------- reading the picture
// Plain picture work on pixels, so the tests run it without a browser. A picture is { data: RGBA bytes, width, height }:
// the top quarter of the game's picture, as wide as the game. Everything the game draws there grows with its height,
// so places are given in game heights. Measured on the user's two pictures (Dec 28 2026, 3840x2160).

// The title "RAID ENDED": how much white there is from 0.125 heights left of the middle to 0.125 right of it, in 90 steps,
// 0-9. The same row is in lib/capture.js, where the helper looks for the title before it takes a picture.
const END_TITLE = '000000382344530345354302492108422238100000573333206622227303822225503933332047222264000000';
const END_TOP = 46 / 2160, END_TALL = 66 / 2160, END_WIDE = 0.25;
// How well the two rise and fall together, 1 for exactly.
function endAlike(a, b) {
  const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { ab += (a[i] - ma) * (b[i] - mb); aa += (a[i] - ma) ** 2; bb += (b[i] - mb) ** 2; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
function hasEndTitle({ data, width, height }) {
  const H = height * 4, n = END_TITLE.length, x0 = Math.round(width / 2 - H * END_WIDE / 2), w = Math.round(H * END_WIDE), y0 = Math.round(H * END_TOP), h = Math.round(H * END_TALL);
  if (x0 < 0) return false;
  const sum = Array(n).fill(0), area = Array(n).fill(0);
  for (let x = 0; x < w; x++) {
    const c = Math.floor(x * n / w);
    for (let y = y0; y < y0 + h; y++) { const o = (y * width + x0 + x) * 4; sum[c] += Math.min(1, Math.max(0, (Math.min(data[o], data[o + 1], data[o + 2]) - 100) / 120)); area[c]++; }
  }
  const white = sum.map((v, i) => v / area[i]);
  return Math.max(...white) > 0.3 && [-1, 0, 1].some(by => endAlike(white, white.map((v, i) => Number(END_TITLE[i + by] || 0))) > 0.85);
}

// The game's digits: 8 x 12 grids, one character per cell, 0-9 = how much of the cell the digit covers.
const END_DIGITS = {
  0: { cells: '069999836832237884000479840027678400663684038326841850168467101687830016896000362987778503777752', aspect: 0.65 },
  1: { cells: '003881001699920079589200010892000008920000089200000892000008920000089200000892002448954448888888', aspect: 0.45 },
  2: { cells: '689999604322228700000049000000390000005800000494000278400049710016950000872000009544444489999998', aspect: 0.69 },
  3: { cells: '899999992222259500004940000583000059641000688882000000680000003900000039100000598877778226777730', aspect: 0.67 },
  4: { cells: '000007700000597000039670002944700186047007700470581004708644468478888897000004700000047000000350', aspect: 0.76 },
  5: { cells: '788888878644444484000000840000008522220089999961111112870000005900000059000000797655568348999930', aspect: 0.66 },
  6: { cells: '168888746843335583000000820000008422221089888871831111778200003882000038830000385844448405888850', aspect: 0.69 },
  7: { cells: '899999983333336900000077000003920000185000005810000193000006700000292000002910000029100000281000', aspect: 0.67 },
  8: { cells: '179999606822238683000048830000488600007839888892684444859300004992000039930000496944449507999960', aspect: 0.69 },
  9: { cells: '179999617822228783000049820000398200003986000039288888890144445900000039000000495544449548999960', aspect: 0.70 },
};
const END_GW = 8, END_GH = 12;
// The digit in one box, or null when it isn't clearly one.
function endDigit(px, [x0, y0, x1, y1]) {
  const lum = (x, y) => { const o = (y * px.width + x) * 4; return Math.max(px.data[o], px.data[o + 1], px.data[o + 2]); };
  const seen = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) seen.push(lum(x, y));
  seen.sort((a, b) => a - b);
  const back = seen[Math.floor(seen.length * 0.3)], peak = seen[Math.floor(seen.length * 0.98)];
  if (peak - back < 60) return null;
  const sum = new Float64Array(END_GW * END_GH), area = new Float64Array(END_GW * END_GH), w = x1 - x0, h = y1 - y0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = Math.floor(y * END_GH / h) * END_GW + Math.floor(x * END_GW / w);
    sum[c] += Math.min(1, Math.max(0, (lum(x0 + x, y0 + y) - back) / (peak - back)));
    area[c]++;
  }
  const near = Object.entries(END_DIGITS).map(([digit, t]) => {
    let d = 0;
    for (let i = 0; i < sum.length; i++) d += Math.abs((area[i] ? sum[i] / area[i] : 0) - t.cells[i] / 9);
    return { digit: Number(digit), d: d / sum.length + Math.abs(w / h - t.aspect) * 0.3 };
  }).sort((a, b) => a.d - b.d);
  return near[0].d <= 0.2 && near[1].d - near[0].d >= 0.03 ? near[0].digit : null;
}
// Numbers as tall as the levels are (0.044 heights) in one row of the picture, left to right: [{ x0, x1, value }].
// value is null for one that couldn't be read.
const END_CAP = 95 / 2160;
function endNumbers(px, top, from = 0, to = px.width) {
  const H = px.height * 4, cap = END_CAP * H, room = Math.round(H * 0.008), y0 = Math.max(0, Math.round(top * H) - room), y1 = Math.min(px.height, Math.round(top * H + cap) + room);
  const bright = (x, y) => { const o = (y * px.width + x) * 4; return Math.max(px.data[o], px.data[o + 1], px.data[o + 2]) > 105; };
  const runs = [];
  let run = null;
  for (let x = Math.max(0, Math.round(from)); x <= Math.min(px.width, Math.round(to)); x++) {
    let a = -1, b = -1;
    if (x < Math.min(px.width, Math.round(to))) for (let y = y0; y < y1; y++) if (bright(x, y)) { if (a < 0) a = y; b = y + 1; }
    if (a < 0) { if (run) runs.push(run); run = null; continue; }
    run = run ? { x0: run.x0, x1: x + 1, y0: Math.min(run.y0, a), y1: Math.max(run.y1, b) } : { x0: x, x1: x + 1, y0: a, y1: b };
  }
  const slack = Math.max(2, H * 0.004), out = [];
  for (const r of runs) {
    const w = r.x1 - r.x0, h = r.y1 - r.y0;
    if (Math.abs(h - cap) > slack || Math.abs(r.y0 - top * H) > slack || w < cap * 0.3 || w > cap * 0.95) continue;
    const digit = endDigit(px, [r.x0, r.y0, r.x1, r.y1]), last = out.at(-1);
    if (last && r.x0 - last.x1 < cap * 0.3) { last.x1 = r.x1; last.value = digit == null || last.value == null ? null : last.value * 10 + digit; } else out.push({ x0: r.x0, x1: r.x1, value: digit });
  }
  return out;
}

// Reads one picture: { level, sure }, level null when there's none on it. Two of the end-of-raid screens have it:
//   "Experience gained": the level at the left end of the bar and the next one at the right end. One apart, they
//   vouch for each other (sure).
//   The first one, with the character: the level beside its badge, left of the character.
// The screens in between (the kill list, the statistics) have the same title and no level.
function readEndPicture(px) {
  const none = { level: null, sure: false }, ok = n => Number.isInteger(n) && n >= 1 && n <= 79;
  if (!hasEndTitle(px)) return none;
  const H = px.height * 4, mid = px.width / 2;
  const bar = endNumbers(px, 397 / 2160), left = bar.filter(b => b.x1 < mid - H * 0.4), right = bar.filter(b => b.x0 > mid + H * 0.4);
  if (left.length === 1 && right.length === 1) return ok(left[0].value) && right[0].value === left[0].value + 1 ? { level: left[0].value, sure: true } : none;
  if (left.length || right.length) return none;
  const own = endNumbers(px, 300 / 2160, mid - H * 0.3, mid - H * 0.05);
  return own.length === 1 && ok(own[0].value) ? { level: own[0].value, sure: false } : none;
}

// ---------------------------------------------------------------- the page
const endUi = { queue: Promise.resolve() };

// A picture of the screen, just taken. The app waits for the answer before it takes the next one.
function raidLevelOnCapture(item) {
  if (Date.now() - (item.at || 0) > 10e3) return; // left from before the page was opened
  endUi.queue = endUi.queue.then(async () => {
    let r = null;
    try {
      const img = await loadImage(`/api/captures/file?id=${encodeURIComponent(item.id)}`), c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      r = readEndPicture(ctx.getImageData(0, 0, c.width, c.height));
    } catch (err) { if (!/could not open/.test(err.message)) console.warn('end of raid screen', err); } // another page of the app was quicker
    await api('/api/raid/level', { method: 'POST', body: JSON.stringify({ id: item.id, level: r?.level ?? null, sure: !!r?.sure }) }).catch(() => {});
  });
  return endUi.queue;
}

// The app set a level by itself.
function onRaidLevel({ mode, level }) {
  if (app.settings.profiles?.[mode]) app.settings.profiles[mode].playerLevel = level;
  if (mode !== app.mode) return;
  // Only this box: something else he's typing in Settings and hasn't saved yet stays.
  document.querySelector('#settings-form [data-profile="playerLevel"]').value = level;
  onModeChanged(); renderQuests(); drawOverlays();
}

const raidLevelWhen = at => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// What Settings says under the level: { text, button: null | { text, act: 'undo' | 'use' } }, or null.
function raidLevelNote(entry, now) {
  if (!entry) return null;
  if (entry.pending) return { text: `Your raid's end screen on ${raidLevelWhen(entry.pending.at)} seemed to say level ${entry.pending.level}. That's too far from ${now} to take by itself; if the next raid says the same, it will.`, button: { text: `Use ${entry.pending.level}`, act: 'use' } };
  if (!entry.level || entry.level !== now) return null;
  return { text: `Read off your raid's end screen, ${raidLevelWhen(entry.at)}. It was ${entry.from}.`, button: { text: `Put ${entry.from} back`, act: 'undo' } };
}
function renderRaidLevel() {
  const box = document.getElementById('raid-level-note'), status = document.getElementById('raid-level-status'), x = app.state?.raidLevel;
  if (!box || !x || !app.settings) return;
  const n = raidLevelNote(x.levels[app.mode], profile().playerLevel || 1);
  const html = n ? `${esc(n.text)}${n.button ? ` <button type="button" data-raid-level="${n.button.act}">${esc(n.button.text)}</button>` : ''}` : '';
  if (box.innerHTML !== html) box.innerHTML = html;
  box.hidden = !n;
  const w = x.watch;
  status.textContent = !app.settings.raidLevel ? '' : w.status === 'on' ? 'Looking for the end-of-raid screen now.' : w.status === 'unsupported' ? 'Works when Tarkov Friend runs on Windows.' : w.status === 'error' ? `It isn't working: ${w.error}` : 'Starts by itself with your next raid. Scav raids don\'t count.';
}
if (typeof document !== 'undefined') {
  document.getElementById('raid-level-note').addEventListener('click', async e => {
    const act = e.target.closest('[data-raid-level]')?.dataset.raidLevel;
    if (!act) return;
    try { app.settings = (await api('/api/raid/level', { method: 'POST', body: JSON.stringify({ mode: app.mode, [act]: true }) })).settings; renderRaidLevel(); }
    catch (err) { toast(err.message, 'warn'); }
  });
}
if (typeof module === 'object') module.exports = { raidLevelNote, readEndPicture, hasEndTitle, END_TITLE };
