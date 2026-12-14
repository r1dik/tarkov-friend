/* Bringing in quests you already have: from old game logs, and from pictures of the quest list.
   Pictures are read here in the app with the bundled Tesseract OCR; nothing is uploaded. */
'use strict';

const importUi = {
  worker: null, workerLoading: null,
  matches: new Map(), // taskId -> match (kept across several pictures)
  busy: false,
  withPrereqs: true,
};

$('#import-toggle').addEventListener('click', () => {
  const panel = $('#import-panel');
  panel.hidden = !panel.hidden;
  if (!panel.hidden) loadRecentShots();
});

// ---------------------------------------------------------------- game logs
$('#import-logs').addEventListener('click', async () => {
  const btn = $('#import-logs');
  btn.disabled = true;
  $('#import-logs-result').textContent = 'Reading your game logs...';
  try {
    const r = await api('/api/progress/import-logs', { method: 'POST', body: '{}' });
    $('#import-logs-result').innerHTML = describeLogImport(r);
    const t = await api(`/api/tasks?mode=${app.mode}`);
    app.progress = t.progress;
    renderQuests(); drawOverlays();
  } catch (err) {
    $('#import-logs-result').textContent = `Couldn't read the logs: ${err.message}`;
  } finally {
    btn.disabled = false;
  }
});

function describeLogImport(r) {
  if (!r.found) return "I couldn't find the game's Logs folder. Set it in Settings, then try again.";
  const parts = Object.entries(r.modes).map(([mode, m]) => {
    const bits = [];
    if (m.done) bits.push(`${m.done} done`);
    if (m.active) bits.push(`${m.active} active`);
    if (m.failed) bits.push(`${m.failed} failed`);
    const what = bits.length ? `marked ${bits.join(', ')}` : 'nothing new to mark';
    const old = m.skippedOld ? `, skipped ${m.skippedOld} from before this season or your fresh start` : '';
    return `<li><b>${esc(MODE_LABEL[mode] || mode)}:</b> ${what}${old}.</li>`;
  });
  const head = `Read ${r.folders} game session${r.folders === 1 ? '' : 's'} with ${r.events} quest update${r.events === 1 ? '' : 's'}.`;
  if (!parts.length) return `${esc(head)} None had quest updates I could place in a game mode. The game may have cleaned out older logs.`;
  return `${esc(head)}<ul>${parts.join('')}</ul>`;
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
  if ($('#import-panel').hidden) return;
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
  if (importUi.busy || !imgs.length) return;
  importUi.busy = true;
  try {
    setOcrStatus('Getting the text reader ready...');
    const worker = await getWorker();
    let text = '';
    for (let i = 0; i < imgs.length; i++) {
      setOcrStatus(`Reading picture ${i + 1} of ${imgs.length}...`);
      const { data } = await worker.recognize(preparePicture(imgs[i]));
      text += '\n' + data.text;
    }
    const { matches } = await api('/api/quests/match', { method: 'POST', body: JSON.stringify({ mode: app.mode, text }) });
    let added = 0;
    for (const m of matches) if (!importUi.matches.has(m.taskId)) { importUi.matches.set(m.taskId, { ...m, pick: m.current === 'done' ? 'done' : 'active', checked: m.current !== 'done' && m.current !== 'active' }); added++; }
    setOcrStatus(matches.length
      ? `Found ${matches.length} quest name${matches.length === 1 ? '' : 's'}${added < matches.length ? ` (${matches.length - added} already listed)` : ''}. Check the list, then save.`
      : "I couldn't find any quest names in that picture. A sharper or closer screenshot of the Tasks list helps.");
    renderOcrResults();
  } catch (err) {
    setOcrStatus(`Couldn't read the picture: ${err.message}`);
  } finally {
    importUi.busy = false;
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
        <td>${esc(m.name)} <span class="muted">${esc(m.trader)}</span>${m.score < 1 ? `<div class="read">Read as "${esc(m.line)}"</div>` : ''}</td>
        <td><select data-pick><option value="active" ${m.pick === 'active' ? 'selected' : ''}>Active</option><option value="done" ${m.pick === 'done' ? 'selected' : ''}>Done</option></select></td>
        <td class="muted">${esc(m.current || '–')}</td>
      </tr>`).join('')}
    </table>
    <div class="ocr-actions">
      <label class="check"><input type="checkbox" id="ocr-prereqs" ${importUi.withPrereqs ? 'checked' : ''}> Also mark the earlier quests they need as done</label>
      <button type="button" id="ocr-save" class="primary" ${checked ? '' : 'disabled'}>Save ${checked} quest${checked === 1 ? '' : 's'}</button>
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
  if (e.target.id === 'ocr-clear') { importUi.matches.clear(); renderOcrResults(); setOcrStatus(''); return; }
  if (e.target.id !== 'ocr-save') return;
  const changes = [...importUi.matches.values()].filter(m => m.checked).map(m => ({ taskId: m.taskId, status: m.pick }));
  const withPrereqs = importUi.withPrereqs;
  e.target.disabled = true;
  try {
    const res = await api('/api/progress/bulk', { method: 'POST', body: JSON.stringify({ mode: app.mode, changes, withPrereqs }) });
    app.progress = res.tasks;
    importUi.matches.clear();
    renderOcrResults();
    setOcrStatus(`Saved ${changes.length} quest${changes.length === 1 ? '' : 's'}${res.prereqsMarked ? `, plus ${res.prereqsMarked} earlier quest${res.prereqsMarked === 1 ? '' : 's'} they need` : ''}.`);
    renderQuests(); drawOverlays();
  } catch (err) {
    e.target.disabled = false;
    setOcrStatus(`Couldn't save: ${err.message}`);
  }
});
