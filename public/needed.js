'use strict';
// Needed items tab: what open quests and the hideout still want, found-in-raid marked, with a count of
// what's already set aside. The user, Dec 18: picked "Items you still need".
const neededUi = { data: null, mode: null, stale: true, timer: null };

function neededShowing() { return $('#tab-needed').classList.contains('active'); }

async function loadNeeded() {
  const mode = app.mode;
  try {
    const d = await api(`/api/needed?mode=${encodeURIComponent(mode)}`);
    if (app.mode !== mode) return;
    for (const it of d.items) it.have = Counts.of(mode, it.id, it.have);
    neededUi.data = d; neededUi.mode = mode; neededUi.stale = false;
    renderNeeded();
  } catch (err) { neededUi.html = null; $('#needed-list').innerHTML = `<p class="muted">Couldn't load the list: ${esc(err.message)}</p>`; }
}

// Called when quests, hideout levels or the character change.
function onNeededChanged(modeChanged) {
  neededUi.stale = true;
  if (modeChanged) neededUi.data = null;
  if (!neededShowing()) return;
  clearTimeout(neededUi.timer);
  neededUi.timer = setTimeout(loadNeeded, 300);
}

function neededUses(it) {
  const kind = $('#needed-kind').value, active = $('#needed-active').checked, fir = $('#needed-fir').checked;
  return it.uses.filter(u => (!kind || u.kind === kind) && (!active || u.kind === 'hideout' || u.active) && (!fir || (u.kind === 'quest' && u.fir)));
}

// again: draw it even when it comes out the same (a number he typed may not be the one that counts).
function renderNeeded({ again = false } = {}) {
  const d = neededUi.data;
  if (!d) return;
  $('#needed-mode').textContent = MODE_LABEL[d.mode] || d.mode;
  const q = $('#needed-search').value.trim();
  const hideDone = $('#needed-hide-done').checked;
  const rows = [];
  for (const it of d.items) {
    const uses = neededUses(it);
    if (!uses.length) continue;
    const total = uses.reduce((a, u) => a + (u.count || 1), 0);
    const need = Math.max(0, total - it.have);
    if (hideDone && !need) continue;
    if (q && !TextFind.has(`${it.name} ${it.shortName} ${(it.anyOf || []).join(' ')} ${uses.map(u => u.task || u.station).join(' ')}`, q)) continue;
    rows.push({ it, uses, total, need, fir: uses.some(u => u.fir) });
  }
  const notes = [];
  if (!d.questsKnown) notes.push("quests couldn't load");
  if (!d.hideoutSet) notes.push('no hideout levels set yet, so every level counts (set them on the Hideout tab)');
  $('#needed-meta').textContent = `${rows.length} items${notes.length ? ` · ${notes.join(' · ')}` : ''}`;
  const html = rows.length ? rows.map(({ it, uses, total, need, fir }) => `
    <div class="needed-row${need ? '' : ' done'}" data-id="${esc(it.id)}">
      <div class="nd-item">${it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : ''}<div><b>${esc(it.name)}</b>${fir ? ' <span class="fir">FIR</span>' : ''}<br><small class="muted">${uses.map(u => u.kind === 'quest'
      ? `${esc(u.task)} ${u.count}${u.fir ? ' FIR' : ''}${u.active ? ' (started)' : ''}`
      : `${esc(u.station)} ${u.level}: ${u.count}`).join(' · ')}${it.group && it.anyCount ? `<br>Any of ${it.anyCount}: ${esc(it.anyOf.join(', '))}${it.anyCount > it.anyOf.length ? ` and ${it.anyCount - it.anyOf.length} more` : ''}` : ''}</small></div></div>
      <div class="nd-count"><span class="nd-need">${need ? `need ${need}` : 'enough'}</span><small class="muted">of ${total}</small></div>
      ${Counts.box(it.id, it.have)}
    </div>`).join('') : '<p class="muted">Nothing matches.</p>';
  // The list loads again after every change. Drawn only when something in it is different, so a click isn't lost to it.
  const box = $('#needed-list');
  if (!again && html === neededUi.html) return;
  const back = Counts.keep(box);
  box.innerHTML = neededUi.html = html;
  back();
}

function saveHave(id, n) {
  const it = neededUi.data?.items.find(x => x.id === id);
  if (!it) return;
  it.have = Counts.clean(n);
  renderNeeded({ again: true });
  Counts.save(neededUi.mode, id, it.have);
}

$('#needed-list').addEventListener('click', e => {
  const b = e.target.closest('button[data-step]');
  if (!b) return;
  const row = b.closest('.needed-row');
  const it = neededUi.data.items.find(x => x.id === row.dataset.id);
  saveHave(it.id, it.have + Number(b.dataset.step));
});
$('#needed-list').addEventListener('input', e => { if (e.target.closest('.nd-have')) e.target.dataset.typing = '1'; });
$('#needed-list').addEventListener('change', e => {
  if (Counts.drawing) return;
  const inp = e.target.closest('.nd-have input');
  if (inp) delete inp.dataset.typing;
  if (inp) saveHave(inp.closest('.needed-row').dataset.id, Math.round(Number(inp.value) || 0));
});
for (const id of ['#needed-active', '#needed-fir', '#needed-hide-done', '#needed-kind']) $(id).addEventListener('change', () => renderNeeded());
$('#needed-search').addEventListener('input', () => renderNeeded());
document.querySelector('.tabs button[data-tab="needed"]').addEventListener('click', () => { if (neededUi.stale || neededUi.mode !== app.mode) loadNeeded(); });
if (neededShowing()) loadNeeded();
