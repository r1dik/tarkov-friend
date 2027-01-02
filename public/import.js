/* Bringing in quests you already have: from old game logs, and from pictures of the quest list.
   Pictures are read here in the app with the bundled Tesseract OCR; nothing is uploaded. */
'use strict';

const importUi = {
  worker: null, workerLoading: null,
  matches: new Map(), // taskId -> match (kept across several pictures)
  busy: false,
  pending: [], // pictures waiting their turn to be read
  captures: new Map(), // app screenshots in this list: id -> { id, url }
  withPrereqs: true,
  mode: null, // the character the listed quests will be saved to
};

$('#import-toggle').addEventListener('click', () => {
  const panel = $('#import-panel');
  panel.hidden = !panel.hidden;
  if (!panel.hidden) { loadRecentShots(); syncCaptures(); renderCaptureHint(); }
});

// ---------------------------------------------------------------- game logs
$('#import-logs').addEventListener('click', () => importGameLogs());
$('#import-logs-result').addEventListener('click', e => {
  const b = e.target.closest('button[data-remap-from]');
  if (b) importGameLogs({ [b.dataset.remapFrom]: b.dataset.remapTo });
});

async function importGameLogs(remap = {}) {
  const btn = $('#import-logs');
  btn.disabled = true;
  $('#import-logs-result').textContent = 'Reading your game logs...';
  try {
    const r = await api('/api/progress/import-logs', { method: 'POST', body: JSON.stringify({ remap }) });
    $('#import-logs-result').innerHTML = describeLogImport(r);
    const t = await api(`/api/tasks?mode=${app.mode}`);
    app.progress = t.progress;
    renderQuests(); drawOverlays();
  } catch (err) {
    $('#import-logs-result').textContent = `Couldn't read the logs: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
}

// "log_2026.12.18_2-03-55_1.3.5.1.49322" -> "Dec 18"
function logFolderDate(name) {
  const m = /log_(\d{4})\.(\d{2})\.(\d{2})/.exec(name || '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : name;
}

function describeLogImport(r) {
  if (!r.found) return "I couldn't find the game's Logs folder. Set it in Settings, then try again.";
  const parts = Object.entries(r.modes).map(([mode, m]) => {
    const bits = [];
    if (m.done) bits.push(`${m.done} done`);
    if (m.active) bits.push(`${m.active} active`);
    if (m.failed) bits.push(`${m.failed} failed`);
    if (m.earlier) bits.push(`${m.earlier} earlier quest${m.earlier === 1 ? '' : 's'} they need filled in`);
    const what = (bits.length ? `marked ${bits.join(', ')}` : 'nothing new to mark') + (m.already ? ` (${m.already} quest${m.already === 1 ? ' was' : 's were'} already set)` : '');
    const old = m.skippedOld ? (mode === 'pvp-season'
      ? `, skipped ${m.skippedOld} from an earlier season or from before your fresh start`
      : `, skipped ${m.skippedOld} from before your fresh start`) : '';
    const elsewhere = Object.entries(m.knownElsewhere || {}).map(([k, n]) => `${n} ${n === 1 ? 'is a' : 'are'} ${MODE_LABEL[k] || k} quest${n === 1 ? '' : 's'}`);
    const odd = m.unmatched ? `, ${m.unmatched} update${m.unmatched === 1 ? '' : 's'} for ${m.unknownIds || '?'} quest ID${m.unknownIds === 1 ? '' : 's'} this mode's list doesn't have${elsewhere.length ? ` (${elsewhere.join(', ')})` : ''}` : '';
    return `<li><b>${esc(MODE_LABEL[mode] || mode)}:</b> ${what}${old}${odd}.</li>`;
  });
  const head = `Read ${r.folders} game session${r.folders === 1 ? '' : 's'} in ${r.folder} with ${r.events} quest update${r.events === 1 ? '' : 's'}.`;
  const notes = [];
  const said = Object.entries(r.rawModes || {}).sort((a, b) => b[1].sessions - a[1].sessions)
    .map(([raw, v]) => `"${raw}" in ${v.sessions} launch${v.sessions === 1 ? '' : 'es'} (${logFolderDate(v.first)}${v.first !== v.last ? ` to ${logFolderDate(v.last)}` : ''}, ${v.quests} quest update${v.quests === 1 ? '' : 's'})`);
  if (said.length) notes.push(`The game named its mode ${said.join(', ')}.`);
  const cl = r.oldSeasonCleared;
  if (cl) notes.push(`${cl.removed ? `On ${new Date(cl.at).toLocaleDateString()} I took ${cl.removed} quest${cl.removed === 1 ? '' : 's'} that old season logs had set off your PvP season character. ` : ''}Logs from before ${new Date(cl.since).toLocaleDateString()} are ignored for your PvP season character.`);
  const heldNames = Object.entries(r.held?.unknownNames || {});
  if (heldNames.length) notes.push(`I held ${heldNames.map(([raw, n]) => `${n} update${n === 1 ? '' : 's'} from sessions in "${raw}" mode`).join(', ')}, a mode name I don't know yet, so none went on a character.`);
  if (r.held?.unnamed) notes.push(`I held ${r.held.unnamed} update${r.held.unnamed === 1 ? '' : 's'} from sessions that didn't say their game mode, because a PvP season is running and they could belong to it. Switch to the character they belong to and read the logs again to bring them in.`);
  if (r.unknownMode) notes.push(`${r.unknownMode} came from sessions that didn't say their game mode, so they went to your ${MODE_LABEL[r.shownMode] || r.shownMode} character.`);
  if (!r.events && r.chats) notes.push(`The logs hold ${r.chats} game chat message${r.chats === 1 ? '' : 's'}, but none read as a quest update${r.unreadable ? ` (${r.unreadable} I couldn't read)` : ''}. The game may write quests differently now.`);
  if (!r.events && !r.chats) notes.push('The logs hold no game chat messages at all, so quest updates may not be written to this folder.');
  const tail = (notes.length ? `<p class="muted">${notes.map(esc).join(' ')}</p>` : '')
    // The game may name its mode differently from the character he plays: offer to put those updates on the one shown.
    // Not from the season: old season logs stay off the PvP character unless he asks.
    + Object.keys(r.modes).filter(m => m === 'regular' && r.shownMode === 'pvp-season' && !(r.remap || {})[m]).map(m =>
      `<p><button type="button" data-remap-from="${esc(m)}" data-remap-to="${esc(r.shownMode)}">Put the ${esc(MODE_LABEL[m] || m)} updates on my ${esc(MODE_LABEL[r.shownMode] || r.shownMode)} character</button> <span class="muted">If you played ${esc(MODE_LABEL[r.shownMode] || r.shownMode)} then, but the game's log called it ${esc(MODE_LABEL[m] || m)}.</span></p>`).join('')
    + Object.entries(r.remap || {}).map(([a, b]) => `<p class="muted">Updates the game logged as ${esc(MODE_LABEL[a] || a)} went to your ${esc(MODE_LABEL[b] || b)} character this time.</p>`).join('');
  if (!parts.length) return `${esc(head)}${tail}`;
  return `${esc(head)}<ul>${parts.join('')}</ul>${tail}`;
}

// ---------------------------------------------------------------- pictures
async function loadRecentShots() {
  try {
    const { files } = await api('/api/screenshots/recent');
    $('#shot-list').innerHTML = files.length
      ? files.map(f => `<button type="button" data-name="${esc(f.name)}" title="Read ${esc(f.name)}"><img loading="lazy" src="/api/screenshots/file?name=${encodeURIComponent(f.name)}" alt=""><span>${esc(new Date(f.mtime).toLocaleString())}</span></button>`).join('')
      : '<p class="muted">No screenshots found in the game\'s screenshot folder yet.</p>';
  } catch { $('#shot-list').innerHTML = ''; }
}

$('#shot-list').addEventListener('click', async e => {
  const btn = e.target.closest('button[data-name]');
  if (!btn) return;
  const img = await loadImage(`/api/screenshots/file?name=${encodeURIComponent(btn.dataset.name)}`);
  readPictures([img]);
});

$('#shot-file').addEventListener('change', async e => {
  const imgs = await Promise.all([...e.target.files].map(fileToImage));
  e.target.value = '';
  readPictures(imgs);
});

const dz = $('#drop-zone');
dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
dz.addEventListener('dragleave', () => dz.classList.remove('over'));
dz.addEventListener('drop', async e => {
  e.preventDefault(); dz.classList.remove('over');
  const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
  if (files.length) readPictures(await Promise.all(files.map(fileToImage)));
});
document.addEventListener('paste', async e => {
  if ($('#import-panel').hidden || (typeof stashWants === 'function' && stashWants()) || (typeof hideoutWants === 'function' && hideoutWants())) return;
  const files = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean);
  if (files.length) readPictures(await Promise.all(files.map(fileToImage)));
});

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not open the picture'));
    img.src = src;
  });
}
function fileToImage(file) {
  const url = URL.createObjectURL(file);
  return loadImage(url).finally(() => setTimeout(() => URL.revokeObjectURL(url), 1000));
}

// Game menus are light text on a dark background; OCR reads dark text on light best.
// Enlarge, make grey, flip if dark, and stretch the contrast.
function preparePicture(img) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const scale = Math.max(1, Math.min(2.5, 3200 / w, Math.sqrt(24e6 / (w * h))));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = g; sum += g;
  }
  const invert = sum / (px.length / 4) < 128;
  let lo = 255, hi = 0;
  for (let i = 0; i < px.length; i += 4) { const g = invert ? 255 - px[i] : px[i]; px[i] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < px.length; i += 4) { const g = Math.round(((px[i] - lo) / span) * 255); px[i] = px[i + 1] = px[i + 2] = g; px[i + 3] = 255; }
  ctx.putImageData(d, 0, 0);
  return c;
}

// Every line the reader found, with its box on the enlarged picture.
function ocrLines(data) {
  const out = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const text = String(l.text || '').trim();
    if (text && l.bbox) out.push({ text, bbox: l.bbox });
  }
  return out;
}

// The color of the row behind each line of text, read from the original picture: the row's dim
// background to the right of the words, leaving out the light text and the black gaps between rows.
// Returns [[line text, 'blue' | 'brown' | null], ...].
function rowColors(img, prepared, lines) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const s = prepared.width / w;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return lines.map(l => {
    const y0 = Math.max(0, Math.floor(l.bbox.y0 / s)), y1 = Math.min(h, Math.ceil(l.bbox.y1 / s));
    const x0 = Math.max(0, Math.floor(l.bbox.x0 / s) - 20), x1 = Math.min(w, Math.ceil(l.bbox.x1 / s) + 400);
    if (y1 - y0 < 2 || x1 - x0 < 10) return [l.text, null];
    return [l.text, rowColorOf(ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data)];
  });
}

function rowColorOf(px) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const hi = Math.max(px[i], px[i + 1], px[i + 2]);
    if (hi < 8 || hi > 90) continue;
    r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
  }
  if (n < 50) return null;
  r /= n; g /= n; b /= n;
  if (b - r >= 10 && g - r >= 5) return 'blue';
  if (r - b >= 12) return 'brown';
  return null;
}

function getWorker() {
  if (importUi.worker) return Promise.resolve(importUi.worker);
  if (!importUi.workerLoading) {
    const base = new URL('vendor/tesseract/', location.href).href;
    importUi.workerLoading = Tesseract.createWorker('eng', 1, {
      workerPath: base + 'worker.min.js',
      corePath: base + 'tesseract-core-simd-lstm.wasm.js',
      langPath: base + 'lang',
      workerBlobURL: false,
      logger: m => { if (m.status && importUi.busy) setOcrStatus(`${m.status}${m.progress ? ` ${Math.round(m.progress * 100)}%` : ''}...`); },
    }).then(async w => {
      // Sparse text: a menu is columns and labels, not paragraphs.
      await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
      importUi.worker = w;
      return w;
    }).catch(err => { importUi.workerLoading = null; throw err; });
  }
  return importUi.workerLoading;
}

function setOcrStatus(text) { $('#ocr-status').textContent = text; }

async function readPictures(imgs) {
  if (!imgs.length) return;
  if (importUi.busy) { importUi.pending.push(...imgs); setOcrStatus(`Reading... ${importUi.pending.length} more picture${importUi.pending.length === 1 ? '' : 's'} waiting.`); return; }
  importUi.busy = true;
  try {
    setOcrStatus('Getting the text reader ready...');
    const worker = await getWorker();
    let text = '';
    const colors = new Map();
    for (let i = 0; i < imgs.length; i++) {
      setOcrStatus(`Reading picture ${i + 1} of ${imgs.length}...`);
      const prepared = preparePicture(imgs[i]);
      const { data } = await worker.recognize(prepared, {}, { text: true, blocks: true });
      const lines = ocrLines(data);
      if (lines.length) {
        for (const [line, color] of rowColors(imgs[i], prepared, lines)) if (color) colors.set(line, color);
        text += '\n' + lines.map(l => l.text).join('\n');
      } else text += '\n' + data.text;
    }
    // A list started for one character keeps going to that character, even if the mode changes meanwhile.
    if (!importUi.matches.size) importUi.mode = app.mode;
    const { matches } = await api('/api/quests/match', { method: 'POST', body: JSON.stringify({ mode: importUi.mode, text }) });
    let added = 0;
    let blue = 0;
    for (const m of matches) {
      // In the trader's Tasks list a completed quest's row is dark blue (the user, Dec 18).
      const done = colors.get(m.line) === 'blue';
      if (done) blue++;
      const had = importUi.matches.get(m.taskId);
      if (had) { if (done && !had.completedRow) Object.assign(had, { pick: 'done', checked: m.current !== 'done', completedRow: true }); continue; }
      importUi.matches.set(m.taskId, { ...m, completedRow: done, pick: m.current === 'done' || done ? 'done' : 'active', checked: done ? m.current !== 'done' : m.current !== 'done' && m.current !== 'active' });
      added++;
    }
    setOcrStatus(matches.length
      ? `Found ${matches.length} quest name${matches.length === 1 ? '' : 's'}${added < matches.length ? ` (${matches.length - added} already listed)` : ''}${blue ? `; ${blue} on a blue row, so set to Done` : ''}. Check the list, then save.`
      : "I couldn't find any quest names in that picture. A sharper or closer screenshot of the Tasks list helps.");
    renderOcrResults();
  } catch (err) {
    setOcrStatus(`Couldn't read the picture: ${err.message}`);
  } finally {
    importUi.busy = false;
    if (importUi.pending.length) readPictures(importUi.pending.splice(0));
  }
}

function renderOcrResults() {
  const list = [...importUi.matches.values()];
  if (!list.length) { $('#ocr-results').innerHTML = ''; return; }
  const checked = list.filter(m => m.checked).length;
  $('#ocr-results').innerHTML = `
    <table class="ocr-table">
      <tr><th></th><th>Quest</th><th>Mark as</th><th>Now</th></tr>
      ${list.map(m => `<tr data-id="${esc(m.taskId)}">
        <td><input type="checkbox" data-check ${m.checked ? 'checked' : ''}></td>
        <td>${esc(m.name)} <span class="muted">${esc(m.trader)}</span>${m.completedRow ? ' <span class="tag done-row">blue row: completed</span>' : ''}${m.score < 1 ? `<div class="read">Read as "${esc(m.line)}"</div>` : ''}</td>
        <td><select data-pick><option value="active" ${m.pick === 'active' ? 'selected' : ''}>Active</option><option value="done" ${m.pick === 'done' ? 'selected' : ''}>Done</option></select></td>
        <td class="muted">${esc(m.current || '–')}</td>
      </tr>`).join('')}
    </table>
    <div class="ocr-actions">
      <label class="check"><input type="checkbox" id="ocr-prereqs" ${importUi.withPrereqs ? 'checked' : ''}> Also mark the earlier quests they need as done</label>
      <button type="button" id="ocr-save" class="primary" ${checked ? '' : 'disabled'}>Save ${checked} quest${checked === 1 ? '' : 's'} to ${esc(MODE_LABEL[importUi.mode] || importUi.mode)}</button>
      <button type="button" id="ocr-clear">Clear list</button>
    </div>`;
}

$('#ocr-results').addEventListener('change', e => {
  if (e.target.id === 'ocr-prereqs') { importUi.withPrereqs = e.target.checked; return; }
  const row = e.target.closest('tr[data-id]');
  if (!row) return;
  const m = importUi.matches.get(row.dataset.id);
  if (e.target.matches('[data-check]')) m.checked = e.target.checked;
  if (e.target.matches('[data-pick]')) m.pick = e.target.value;
  renderOcrResults();
});

$('#ocr-results').addEventListener('click', async e => {
  if (e.target.id === 'ocr-clear') { importUi.matches.clear(); renderOcrResults(); setOcrStatus(''); deleteCaptures(); return; }
  if (e.target.id !== 'ocr-save') return;
  const changes = [...importUi.matches.values()].filter(m => m.checked).map(m => ({ taskId: m.taskId, status: m.pick }));
  const withPrereqs = importUi.withPrereqs;
  e.target.disabled = true;
  try {
    const res = await api('/api/progress/bulk', { method: 'POST', body: JSON.stringify({ mode: importUi.mode, changes, withPrereqs }) });
    if (importUi.mode === app.mode) app.progress = res.tasks;
    importUi.matches.clear();
    renderOcrResults();
    deleteCaptures();
    setOcrStatus(`Saved ${changes.length} quest${changes.length === 1 ? '' : 's'} to your ${MODE_LABEL[res.mode] || res.mode} character${res.prereqsMarked ? `, plus ${res.prereqsMarked} earlier quest${res.prereqsMarked === 1 ? '' : 's'} they need` : ''}.`);
    renderQuests(); drawOverlays();
  } catch (err) {
    e.target.disabled = false;
    setOcrStatus(`Couldn't save: ${err.message}`);
  }
});

// ------------------------------------------------- the app's own screenshots
// Pictures taken by the button or the hotkey wait in the app's temp folder and are
// read as they arrive. They're deleted when the list is saved or cleared.
function renderCaptureHint() {
  const c = app.state?.capture || {};
  const hk = c.hotkey || {};
  const row = $('#capture-row');
  if (!row) return;
  $('#capture-now').disabled = c.supported === false;
  let hint;
  if (c.supported === false) hint = 'Taking screenshots works when Tarkov Friend runs on Windows. You can still drop or paste a picture.';
  else if (hk.status === 'on') hint = `Hotkey ${hk.label} is on: open your Tasks list in the game and press it. Take more as you scroll.`;
  else if (hk.error) hint = `Hotkey ${hk.label || ''}: ${hk.error}`;
  else hint = 'With one monitor, pick "in 5 seconds" and switch to the game, or set a hotkey in Settings to take one while you play.';
  $('#capture-hint').textContent = hint;
  const st = $('#hotkey-status');
  if (st) st.textContent = hk.status === 'on' ? `On. Press ${hk.label} in the game to read your quest list.` : (hk.error || '');
  const n = importUi.captures.size;
  $('#capture-list').innerHTML = n
    ? [...importUi.captures.values()].map(x => `<span class="cap"><img src="${x.url}" alt=""></span>`).join('') + `<span class="muted cap-note">${n} screenshot${n === 1 ? '' : 's'} kept until you save or clear the list.</span>`
    : '';
}

$('#capture-now').addEventListener('click', async () => {
  const btn = $('#capture-now');
  const delay = Number($('#capture-delay').value) || 0;
  btn.disabled = true;
  try {
    for (let s = delay; s > 0; s--) { btn.textContent = `Taking it in ${s}...`; await new Promise(r => setTimeout(r, 1000)); }
    btn.textContent = 'Taking it...';
    const item = await api('/api/capture', { method: 'POST', body: '{}' });
    await onCapture(item);
  } catch (err) {
    setOcrStatus(err.message);
  } finally {
    btn.textContent = 'Take a screenshot';
    btn.disabled = app.state?.capture?.supported === false;
  }
});

// Called for the button, the hotkey (through the live event stream) and on reopen.
async function onCapture(item) {
  if (!item?.id || importUi.captures.has(item.id) || (typeof stashUi !== 'undefined' && stashUi.captures.has(item.id)) || (typeof hideoutUi !== 'undefined' && hideoutUi.captures.has(item.id))) return;
  // The raid's extract list, which the app takes by itself when the game shows it.
  if (item.purpose === 'extracts') return extractsOnCapture(item);
  if (item.purpose === 'raid-level') return raidLevelOnCapture(item);
  // Loot checks and scans go to the loot checker, which reads them and deletes them at once.
  if (String(item.purpose || '').startsWith('loot') && typeof lootOnCapture === 'function') return lootOnCapture(item);
  // Stash pictures: asked for by the stash panel, or taken with the hotkey while it's open.
  if (item.purpose === 'stash' || (!item.purpose && typeof stashWants === 'function' && stashWants())) return stashOnCapture(item);
  // Hideout pictures: asked for by the Hideout tab, or taken with the hotkey while it's showing.
  if (typeof hideoutOnCapture === 'function' && (item.purpose === 'hideout' || (!item.purpose && typeof hideoutWants === 'function' && hideoutWants()))) return hideoutOnCapture(item);
  const url = `/api/captures/file?id=${encodeURIComponent(item.id)}`;
  importUi.captures.set(item.id, { id: item.id, url });
  if ($('#import-panel').hidden) { showTab('quests'); $('#import-panel').hidden = false; loadRecentShots(); }
  if (item.source === 'hotkey') toast('Screenshot taken. Reading your quest list...');
  renderCaptureHint();
  try { readPictures([await loadImage(url)]); }
  catch (err) { setOcrStatus(`Couldn't open the screenshot: ${err.message}`); }
}

async function syncCaptures() {
  try {
    const { items } = await api('/api/captures');
    for (const it of items) await onCapture(it);
  } catch { /* server busy */ }
}

function onCapturesCleared(d) {
  const hc = typeof hideoutUi !== 'undefined' ? hideoutUi.captures : new Map();
  if (Array.isArray(d?.ids)) for (const id of d.ids) { importUi.captures.delete(id); stashUi.captures.delete(id); hc.delete(id); }
  else { importUi.captures.clear(); stashUi.captures.clear(); hc.clear(); }
  renderCaptureHint();
}

function deleteCaptures() {
  const ids = [...importUi.captures.keys()];
  importUi.captures.clear();
  renderCaptureHint();
  if (ids.length) api('/api/captures/clear', { method: 'POST', body: JSON.stringify({ ids }) }).catch(() => {});
}

// The hotkey box records the keys you press, like Ctrl+Shift+F9.
const KEY_NAMES = { Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Delete: 'Delete', Pause: 'Pause', ScrollLock: 'ScrollLock' };
function recordHotkey(e) {
  if (e.key === 'Tab' || e.key === 'Enter') return;
  e.preventDefault();
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean);
  // The box is filled in from here, not typed in, so the browser sends no change event of its own when he leaves
  // it. The Loot tab saves on that event, so its keys were never saved and stayed Off (the user, Dec 27).
  const put = v => { if (e.target.value === v) return; e.target.value = v; e.target.dispatchEvent(new Event('change', { bubbles: true })); };
  if ((e.key === 'Backspace' || e.key === 'Escape') && !mods.length) return put('');
  let key = null;
  if (/^F([1-9]|1\d|2[0-4])$/.test(e.key)) key = e.key;
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^Numpad[0-9]$/.test(e.code)) key = 'Num' + e.code.slice(6);
  else if (KEY_NAMES[e.key]) key = KEY_NAMES[e.key];
  if (!key) return; // only modifiers so far
  put([...mods, key].join('+'));
}
for (const el of document.querySelectorAll('#capture-hotkey, .hotkey-input')) el.addEventListener('keydown', recordHotkey);
