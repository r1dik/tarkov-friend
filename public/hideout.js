'use strict';
// Hideout tab: the level built for each station, per character, what the next level needs, the items
// to keep, and reading station levels (or the PMC level) from a picture of the game's screens.
// The user, Dec 18: "can it track things when we upgrade parts of the hideout" -> "Do both".
const hideoutUi = { data: null, mode: null, loading: null, captures: new Map(), found: new Map(), pmcLevel: null, busy: false, pending: [], builtOpen: false };

function hideoutWants() { return $('#tab-hideout').classList.contains('active'); }
function setHideoutStatus(text) { $('#hideout-ocr-status').textContent = text; }

async function loadHideout(force = false) {
  if (!force && hideoutUi.data && hideoutUi.mode === app.mode) return hideoutUi.data;
  const mode = app.mode;
  if (!force && hideoutUi.loading?.mode === mode) return hideoutUi.loading.p;
  const p = api(`/api/hideout?mode=${encodeURIComponent(mode)}`).then(d => {
    if (app.mode !== mode) return d;
    hideoutUi.data = d; hideoutUi.mode = mode;
    renderHideout();
    return d;
  }).catch(err => {
    $('#hideout-stations').innerHTML = `<p class="muted">Couldn't load the hideout list: ${esc(err.message)}</p>`;
    throw err;
  }).finally(() => { if (hideoutUi.loading?.p === p) hideoutUi.loading = null; });
  hideoutUi.loading = { mode, p };
  return p;
}

function hideoutItemLine(id, count, extra = '') {
  const cur = hideoutUi.data.moneyIds?.[id];
  if (cur) return `<li class="money"><b>${cur}${Math.round(count).toLocaleString('en-US')}</b></li>`;
  const it = hideoutUi.data.items[id] || {};
  return `<li title="${esc(it.name || id)}${extra ? `\n${esc(extra)}` : ''}">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : ''}<span class="hn">${esc(it.shortName || it.name || id)}</span> <b>×${count}</b></li>`;
}

function hideoutNeedsHtml(lv) {
  const parts = [];
  if (lv.items.length) parts.push(`<ul class="hideout-items">${lv.items.map(i => hideoutItemLine(i.id, i.count)).join('')}</ul>`);
  const other = [
    ...lv.stations.map(s => `${esc(s.name)} ${s.level}`),
    ...lv.traders.map(t => `${esc(t.name)} LL${t.level}`),
    ...lv.skills.map(s => `${esc(s.name)} ${s.level}`),
  ];
  if (other.length) parts.push(`<p class="small">Needs ${other.join(', ')}</p>`);
  if (lv.seconds) parts.push(`<p class="small muted">Takes ${hideoutDuration(lv.seconds)}</p>`);
  return parts.join('') || '<p class="small muted">Nothing else needed.</p>';
}

function hideoutDuration(s) {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

function renderHideout() {
  const d = hideoutUi.data;
  if (!d) return;
  $('#hideout-mode').textContent = MODE_LABEL[d.mode] || d.mode;
  const banner = $('#hideout-banner');
  banner.hidden = !(d.error || d.stale);
  banner.textContent = d.error || (d.stale ? "Couldn't reach tarkov.dev, this list is from the last update." : '');
  const card = st => {
    const have = d.built[st.id] || 0;
    const top = st.levels[st.levels.length - 1].level;
    const next = st.levels.find(lv => lv.level > have);
    const opts = [0, ...st.levels.map(lv => lv.level)].filter((v, i, a) => a.indexOf(v) === i)
      .map(n => `<option value="${n}"${n === have ? ' selected' : ''}>${n === 0 ? 'Not built' : `Level ${n}`}</option>`).join('');
    return `<div class="hideout-station${next ? '' : ' maxed'}">
      <div class="hs-head"><b>${esc(st.name)}</b>
        <select data-station="${esc(st.id)}" aria-label="${esc(st.name)} level built">${opts}</select></div>
      ${next ? `<div class="hs-next"><span class="muted small">Level ${next.level} needs</span>${hideoutNeedsHtml(next)}</div>` : `<p class="small muted">Fully built (level ${top}).</p>`}
    </div>`;
  };
  // Stations still to build stay on top; fully built ones go in a fold at the bottom, where their
  // level can still be changed. The user, Dec 18: "move it to the bottom out of the way but still accessible".
  const isBuilt = st => !st.levels.some(lv => lv.level > (d.built[st.id] || 0));
  const todo = d.stations.filter(st => !isBuilt(st));
  const built = d.stations.filter(isBuilt);
  $('#hideout-stations').innerHTML = todo.map(card).join('')
    + (built.length ? `<details class="hideout-built" id="hideout-built"${hideoutUi.builtOpen ? ' open' : ''}><summary>Fully built (${built.length})</summary><div class="hideout-built-list">${built.map(card).join('')}</div></details>` : '');
  $('#hideout-built')?.addEventListener('toggle', e => { hideoutUi.builtOpen = e.target.open; });
  renderKeepList();
}

function renderKeepList() {
  const d = hideoutUi.data;
  const next = $('#hideout-next-only').checked;
  const list = next ? d.keepNext : d.keep;
  const money = Object.entries((next ? d.moneyNext : d.money) || {}).map(([c, n]) => `${c}${Math.round(n).toLocaleString('en-US')}`).join(', ');
  if (!list.length && !money) { $('#hideout-keep-list').innerHTML = '<p class="muted">Nothing left to collect. Every station is built.</p>'; return; }
  const total = list.reduce((a, k) => a + (d.items[k.id]?.buy || 0) * k.count, 0);
  $('#hideout-keep-list').innerHTML = `${money ? `<p>Money: <b>${money}</b></p>` : ''}<p class="muted small">${list.length} kinds of item${total ? `, about ${rub(total)} to buy them all at today's prices` : ''}. Hover an item to see which stations want it.</p>
    <ul class="hideout-items keep">${list.map(k => hideoutItemLine(k.id, k.count, k.uses.map(u => `${u.station} level ${u.level}: ${u.count}`).join('\n'))).join('')}</ul>`;
}

$('#hideout-next-only').addEventListener('change', () => { if (hideoutUi.data) renderKeepList(); });

async function saveHideoutLevels(levels, source = 'manual') {
  const mode = hideoutUi.mode || app.mode;
  const res = await api('/api/hideout', { method: 'POST', body: JSON.stringify({ mode, levels, source }) });
  if (res.profile && app.settings?.profiles) { app.settings.profiles[res.mode] = res.profile; fillProfile(); }
  await loadHideout(true);
  return res;
}

$('#hideout-stations').addEventListener('change', async e => {
  const sel = e.target.closest('select[data-station]');
  if (!sel) return;
  sel.disabled = true;
  try { await saveHideoutLevels({ [sel.dataset.station]: Number(sel.value) }); }
  catch (err) { toast(`Couldn't save: ${err.message}`, 'warn'); sel.disabled = false; }
});

function onHideoutModeChanged() {
  hideoutUi.data = null;
  // A picture read belongs to the character it was read for. Switching drops it, so its levels can't be saved
  // onto the other one (the user, Dec 18: a PvP read was still showing on PvE).
  if (hideoutUi.found.size || hideoutUi.pmcLevel) clearHideoutOcr(`The picture read was for your other character, so it was cleared. Take the picture again for ${MODE_LABEL[app.mode] || app.mode}.`);
  if (hideoutWants()) loadHideout().catch(() => {});
}
// A change saved from another window or the phone.
function onHideoutEvent(d) {
  if (d?.mode === hideoutUi.mode && hideoutWants()) loadHideout(true).catch(() => {});
  else if (d?.mode === hideoutUi.mode) hideoutUi.data = null;
}

document.querySelector('.tabs button[data-tab="hideout"]').addEventListener('click', () => loadHideout().catch(() => {}));
if (hideoutWants()) loadHideout().catch(() => {});

// ------------------------------------------------------------ reading a picture
// Words with where they sit, for the server to find station names and the level next to each.
function hideoutWords(data) {
  const out = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) {
    if (w.text && w.bbox) out.push({ text: w.text, x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 });
  }
  return out;
}

// The Hideout's bottom bar prints each level as "01", "02"... under the icon, left of the name, in a font
// the text reader misreads. Read those numbers from the picture itself; what they say wins.
function readBarLevels(img, prepared, stations) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const k = w / prepared.width;
  let pixels = null, barSeen = false;
  const unseen = [];
  for (const f of stations) {
    if (!f.box || !f.cap) continue;
    if (!pixels) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      pixels = { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
    }
    const box = { x0: f.box.x0 * k, y0: f.box.y0 * k, x1: f.box.x1 * k, y1: f.box.y1 * k };
    const r = hideoutDigits.readLevel(pixels, box, f.cap * k);
    if (!r.seen) { unseen.push(f); continue; }
    if (r.level != null) barSeen = true;
    const s = hideoutUi.data?.stations.find(x => x.id === f.stationId);
    const max = s ? s.levels.reduce((m, lv) => Math.max(m, lv.level), 0) : 9;
    // Something is printed there but can't be read for sure (a badge often covers it): leave it to him.
    f.level = r.level != null && r.level <= max ? r.level : null;
  }
  // In that bar a station with no number under it shows none; a number found further along belongs to the next one.
  if (barSeen) for (const f of unseen) f.level = null;
}

async function readHideoutPictures(imgs) {
  if (!imgs.length) return;
  if (hideoutUi.busy) { hideoutUi.pending.push(...imgs); return; }
  hideoutUi.busy = true;
  try {
    setHideoutStatus('Getting the text reader ready...');
    await loadHideout();
    const worker = await getWorker();
    const mode = hideoutUi.mode;
    let stations = 0;
    for (let i = 0; i < imgs.length; i++) {
      setHideoutStatus(`Reading picture ${i + 1} of ${imgs.length}...`);
      const prepared = preparePicture(imgs[i]);
      const { data } = await worker.recognize(prepared, {}, { blocks: true });
      const res = await api('/api/hideout/match', { method: 'POST', body: JSON.stringify({ mode, words: hideoutWords(data) }) });
      readBarLevels(imgs[i], prepared, res.stations);
      for (const f of res.stations) {
        const prev = hideoutUi.found.get(f.stationId);
        // A level read beats none; otherwise the newer picture wins.
        if (prev && f.level == null) continue;
        const level = f.level ?? f.current;
        hideoutUi.found.set(f.stationId, { ...f, pick: level, checked: f.level != null && f.level !== f.current });
        stations++;
      }
      if (res.pmcLevel) hideoutUi.pmcLevel = { level: res.pmcLevel, now: res.playerLevel };
    }
    if (mode !== app.mode) { clearHideoutOcr(`That picture was read for your other character, so it was dropped. Take it again for ${MODE_LABEL[app.mode] || app.mode}.`); return; }
    const withLevel = [...hideoutUi.found.values()].filter(f => f.level != null).length;
    setHideoutStatus(stations
      ? `Found ${hideoutUi.found.size} station${hideoutUi.found.size === 1 ? '' : 's'}${withLevel < hideoutUi.found.size ? `, with a level read for ${withLevel}` : ''}. Check the levels, then save.`
      : hideoutUi.pmcLevel ? 'Read your PMC level. Check it, then save.'
        : "I couldn't find any station names in that picture. A screenshot of the Hideout with the station names and levels showing works best.");
    renderHideoutOcr();
  } catch (err) {
    setHideoutStatus(`Couldn't read the picture: ${err.message}`);
  } finally {
    hideoutUi.busy = false;
    if (hideoutUi.pending.length) readHideoutPictures(hideoutUi.pending.splice(0));
  }
}

function renderHideoutOcr() {
  const box = $('#hideout-ocr');
  const rows = [...hideoutUi.found.values()];
  const st = hideoutUi.data?.stations || [];
  let html = '';
  if (hideoutUi.pmcLevel) {
    const { level, now } = hideoutUi.pmcLevel;
    html += `<p>PMC level read: <b>${level}</b> (set to ${now} now). <button type="button" id="hideout-save-pmc">Save level ${level}</button></p>`;
  }
  if (rows.length) {
    html += `<table class="ocr-table"><thead><tr><th></th><th>Station</th><th>Now</th><th>Read from the picture</th></tr></thead><tbody>${rows.map(f => {
      const s = st.find(x => x.id === f.stationId);
      const levels = [0, ...(s?.levels || []).map(lv => lv.level)];
      return `<tr><td><input type="checkbox" data-hid="${esc(f.stationId)}"${f.checked ? ' checked' : ''}></td>
        <td>${esc(f.name)}</td><td>${f.current || 'Not built'}</td>
        <td><select data-hpick="${esc(f.stationId)}">${levels.map(n => `<option value="${n}"${n === f.pick ? ' selected' : ''}>${n === 0 ? 'Not built' : `Level ${n}`}</option>`).join('')}</select>${f.level == null ? ' <small class="muted">no level read, pick it</small>' : ''}</td></tr>`;
    }).join('')}</tbody></table>
    <div class="capture-row"><button type="button" id="hideout-save-ocr">Save ticked levels</button> <button type="button" id="hideout-clear-ocr">Clear</button></div>`;
  } else if (hideoutUi.pmcLevel) html += '<div class="capture-row"><button type="button" id="hideout-clear-ocr">Clear</button></div>';
  box.innerHTML = html;
}

$('#hideout-ocr').addEventListener('change', e => {
  const cb = e.target.closest('input[data-hid]');
  if (cb) { const f = hideoutUi.found.get(cb.dataset.hid); if (f) f.checked = cb.checked; }
  const sel = e.target.closest('select[data-hpick]');
  if (sel) { const f = hideoutUi.found.get(sel.dataset.hpick); if (f) { f.pick = Number(sel.value); f.checked = true; renderHideoutOcr(); } }
});

$('#hideout-ocr').addEventListener('click', async e => {
  if (e.target.id === 'hideout-clear-ocr') return clearHideoutOcr('Cleared.');
  if (e.target.id === 'hideout-save-ocr') {
    const levels = {};
    for (const f of hideoutUi.found.values()) if (f.checked) levels[f.stationId] = f.pick;
    if (!Object.keys(levels).length) return setHideoutStatus('Nothing is ticked.');
    e.target.disabled = true;
    try {
      await saveHideoutLevels(levels, 'screenshot');
      clearHideoutOcr(`Saved ${Object.keys(levels).length} station level${Object.keys(levels).length === 1 ? '' : 's'}.`);
    } catch (err) { e.target.disabled = false; setHideoutStatus(`Couldn't save: ${err.message}`); }
  }
  if (e.target.id === 'hideout-save-pmc') {
    const level = hideoutUi.pmcLevel?.level;
    try {
      await saveSetting({ profiles: { [hideoutUi.mode || app.mode]: { playerLevel: level } } });
      hideoutUi.pmcLevel = null;
      if (!hideoutUi.found.size) clearHideoutOcr(`PMC level set to ${level}.`);
      else { setHideoutStatus(`PMC level set to ${level}.`); renderHideoutOcr(); }
    } catch (err) { setHideoutStatus(`Couldn't save: ${err.message}`); }
  }
});

function clearHideoutOcr(msg) {
  hideoutUi.found.clear();
  hideoutUi.pmcLevel = null;
  renderHideoutOcr();
  setHideoutStatus(msg || '');
  const ids = [...hideoutUi.captures.keys()];
  hideoutUi.captures.clear();
  if (ids.length) api('/api/captures/clear', { method: 'POST', body: JSON.stringify({ ids }) }).catch(() => {});
}

async function hideoutOnCapture(item) {
  if (!item?.id || hideoutUi.captures.has(item.id)) return;
  const url = `/api/captures/file?id=${encodeURIComponent(item.id)}`;
  hideoutUi.captures.set(item.id, url);
  if (!hideoutWants()) showTab('hideout');
  if (item.source === 'hotkey') toast('Screenshot taken. Reading your hideout...');
  try { readHideoutPictures([await loadImage(url)]); }
  catch (err) { setHideoutStatus(`Couldn't open the screenshot: ${err.message}`); }
}

$('#hideout-capture').addEventListener('click', async () => {
  const btn = $('#hideout-capture');
  const delay = Number($('#hideout-delay').value) || 0;
  btn.disabled = true;
  try {
    for (let s = delay; s > 0; s--) { btn.textContent = `Taking it in ${s}...`; await new Promise(r => setTimeout(r, 1000)); }
    btn.textContent = 'Taking it...';
    const item = await api('/api/capture', { method: 'POST', body: JSON.stringify({ purpose: 'hideout' }) });
    await hideoutOnCapture({ ...item, purpose: 'hideout' });
  } catch (err) {
    setHideoutStatus(err.message);
  } finally {
    btn.textContent = 'Take a screenshot';
    btn.disabled = app.state?.capture?.supported === false;
  }
});

$('#hideout-file').addEventListener('change', async e => {
  const imgs = await Promise.all([...e.target.files].map(fileToImage));
  e.target.value = '';
  readHideoutPictures(imgs);
});
const hdz = $('#hideout-drop');
hdz.addEventListener('dragover', e => { e.preventDefault(); hdz.classList.add('over'); });
hdz.addEventListener('dragleave', () => hdz.classList.remove('over'));
hdz.addEventListener('drop', async e => {
  e.preventDefault(); hdz.classList.remove('over');
  const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
  if (files.length) readHideoutPictures(await Promise.all(files.map(fileToImage)));
});
document.addEventListener('paste', async e => {
  if (!hideoutWants()) return;
  const files = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean);
  if (files.length) readHideoutPictures(await Promise.all(files.map(fileToImage)));
});
