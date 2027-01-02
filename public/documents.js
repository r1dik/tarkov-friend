'use strict';
// Documents tab: tap each battle pass document you find. Counts by type, today and in all, next to the day's limit
// and what the season's whole battle pass takes.
const docUi = { data: null, mode: null, stale: true, saving: 0, taps: 0, timer: null };
const docsShowing = () => $('#tab-documents').classList.contains('active');

async function loadDocuments() {
  const mode = app.mode, taps = docUi.taps;
  try {
    const d = await api(`/api/documents?mode=${encodeURIComponent(mode)}`);
    if (app.mode !== mode || docUi.saving || docUi.taps !== taps) return; // out of date: something was tapped meanwhile
    docUi.data = d; docUi.mode = mode; docUi.stale = false;
    renderDocuments();
  } catch (err) { $('#doc-types').innerHTML = `<p class="muted">Couldn't load the documents: ${esc(err.message)}</p>`; }
}

// Tapped in another window or on the phone, or another character picked.
function onDocumentsChanged() {
  docUi.stale = true;
  clearTimeout(docUi.timer);
  if (docsShowing()) docUi.timer = setTimeout(() => { if (!docUi.saving) loadDocuments(); }, 250);
}

// No picture for this one yet: last season's of the same kind, or nothing.
function docOldPic(img) {
  if (img.dataset.old) { img.src = img.dataset.old; delete img.dataset.old; } else img.style.visibility = 'hidden';
}

function docTimeLeft(ms) {
  const min = Math.max(1, Math.round(ms / 60e3)), h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}

function renderDocClock() {
  const d = docUi.data;
  if (!d) return;
  if (d.endsAt && d.endsAt <= Date.now()) return onDocumentsChanged(); // the day is over: ask for the new one
  $('#doc-clock').textContent = d.endsAt ? `Starts over in about ${docTimeLeft(d.endsAt - Date.now())}` : 'The 24 hours start with your first tap';
  $('#doc-new-day').hidden = !d.count;
}

// What the season's whole battle pass takes, next to what's been tapped here. Only this season's types count.
function renderDocPass(d) {
  $('#doc-pass').hidden = !d.pass;
  if (!d.pass) return;
  const total = d.pass.documents, found = d.types.reduce((a, t) => a + (d.all[t.id] || 0), 0), togo = Math.max(0, total - found);
  $('#doc-total').innerHTML = `<b>${total}</b> documents for the whole battle pass`;
  $('#doc-togo').textContent = togo ? `${found} found so far, ${togo} to go` : `${found} found, as many as the whole pass takes`;
  $('#doc-pass-bar').style.width = `${Math.min(100, 100 * found / total)}%`;
  $('#doc-pass-note').textContent = `That's for all ${d.pass.rewards} rewards on its ${d.pass.pages} pages, by three player sites, not confirmed by the game's makers. Only what you tap here comes off, so with documents from tasks or the Expansion Hub you need fewer. There's no total per type, because which types a reward takes differs from player to player.`;
}

function renderDocuments() {
  const d = docUi.data;
  if (!d) return;
  const left = Math.max(0, d.limit - d.count), label = MODE_LABEL[d.mode] || d.mode;
  $('#doc-count').innerHTML = `<b>${d.count}</b> of ${d.limitSet ? '' : 'about '}${d.limit} today`;
  $('#doc-left').textContent = left ? `${left} left on ${label}` : `That's the day's limit on ${label}. Players say no more show up in raids until the count starts over.`;
  $('#doc-bar').style.width = `${Math.min(100, Math.round(100 * d.count / d.limit))}%`;
  $('#doc-bar').classList.toggle('full', !left);
  if (document.activeElement !== $('#doc-limit')) $('#doc-limit').value = d.limit;
  $('#doc-limit-label').textContent = `Daily limit on ${label}`;
  $('#doc-limit-note').textContent = d.limitSet ? `Set by you. A player guide says ${d.guideLimit}.` : `${d.guideLimit} is one player guide's number, not confirmed. The game's battle pass screen shows the real one, so change it here if yours is different.`;
  $('#doc-season').textContent = d.seasonName;
  renderDocPass(d);
  $('#doc-types').innerHTML = d.types.map(t => { const n = d.today[t.id] || 0, all = d.all[t.id] || 0; return `<div class="doc-type${n ? ' some' : ''}" data-id="${esc(t.id)}">
      <button type="button" class="doc-add" data-step="1" aria-label="Found one: ${esc(t.name)}">${t.icon ? `<img src="${esc(t.icon)}" data-old="${esc(t.oldIcon)}" alt="" onerror="docOldPic(this)">` : ''}<span class="doc-name">${esc(t.name)}</span><b class="doc-n">${n}</b></button>
      <div class="doc-foot"><span class="muted small">${all} in all</span><button type="button" data-step="-1" aria-label="One less: ${esc(t.name)}"${n ? '' : ' disabled'}>&minus;</button></div></div>`; }).join('');
  renderDocClock();
}

async function saveDocuments(body, change) {
  if (!docUi.data) return;
  docUi.taps++; docUi.saving++;
  change?.(docUi.data);
  renderDocuments();
  try { await api('/api/documents', { method: 'POST', body: JSON.stringify({ mode: docUi.mode, ...body }) }); }
  catch (err) { toast(`Couldn't save: ${err.message}`, 'warn'); }
  docUi.saving--;
  onDocumentsChanged(); // the app's own numbers, also after a failed save
}

$('#doc-types').addEventListener('click', e => {
  const b = e.target.closest('button[data-step]');
  if (!b) return;
  const id = b.closest('[data-id]').dataset.id, step = Number(b.dataset.step);
  if (step < 0 && !docUi.data.today[id]) return;
  saveDocuments({ id, step }, d => {
    d.today[id] = (d.today[id] || 0) + step;
    d.all[id] = Math.max(0, (d.all[id] || 0) + step);
    d.count += step;
    d.endsAt = d.count ? d.endsAt || Date.now() + 24 * 3600e3 : null;
  });
});
$('#doc-new-day').addEventListener('click', () => {
  if (confirm("Start today's count over at 0? What you've found in all stays.")) saveDocuments({ newDay: true }, d => { d.today = {}; d.count = 0; d.endsAt = null; });
});
$('#doc-limit').addEventListener('change', e => {
  const n = Math.round(Number(e.target.value));
  e.target.blur();
  saveDocuments({ limit: n >= 1 ? n : null }, d => { d.limit = n >= 1 ? n : d.guideLimit; d.limitSet = n >= 1; });
});
setInterval(() => { if (docsShowing()) renderDocClock(); }, 20e3);
document.querySelector('.tabs button[data-tab="documents"]').addEventListener('click', () => { if (docUi.stale || docUi.mode !== app.mode) loadDocuments(); else renderDocClock(); });
