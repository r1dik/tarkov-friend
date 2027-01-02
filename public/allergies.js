'use strict';
// Allergies tab: which food and medical items the PvP season character reacts to, marked by hand.
// Always the season character, whichever mode is picked at the top: the others have no traits.
const allergyUi = { data: null, stale: true, saving: 0, marks: 0, timer: null };
const ALLERGY_GROUPS = [['food', 'Food'], ['drink', 'Drinks'], ['pill', 'Pills and balms'], ['injector', 'Injectors'], ['care', 'Medkits, bandages and splints']];

const allergiesShowing = () => $('#tab-allergies').classList.contains('active');

async function loadAllergies() {
  const marks = allergyUi.marks;
  try {
    const d = await api('/api/allergies');
    if (allergyUi.saving || allergyUi.marks !== marks) return; // something was marked while this was on its way: it's out of date
    allergyUi.stale = false;
    if (JSON.stringify(d) === JSON.stringify(allergyUi.data)) return; // nothing new, so don't redraw under the mouse
    allergyUi.data = d;
    renderAllergies();
  } catch (err) { $('#allergy-list').innerHTML = `<p class="muted">Couldn't load the items: ${esc(err.message)}</p>`; }
}

// Marked here, in another window or on the phone, or the character started fresh.
function onAllergiesChanged() {
  allergyUi.stale = true;
  clearTimeout(allergyUi.timer);
  if (allergiesShowing()) allergyUi.timer = setTimeout(() => { if (!allergyUi.saving) loadAllergies(); }, 300);
}

const allergyPic = it => (it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : '');

function renderAllergies() {
  const d = allergyUi.data;
  if (!d) return;
  const found = d.items.filter(i => i.state === 'allergic'), safe = d.items.filter(i => i.state === 'safe').length;
  const slots = found.map(i => `<div class="al-slot found" data-id="${esc(i.id)}">${allergyPic(i)}<b>${esc(i.name)}</b><button type="button" data-set="" title="Not an allergy: back to not tried" aria-label="Take ${esc(i.name)} off">&times;</button></div>`);
  for (let n = found.length; n < d.total; n++) slots.push('<div class="al-slot"><span class="al-q">?</span><span class="muted">Not found yet</span></div>');
  $('#allergy-slots').innerHTML = slots.join('');
  $('#allergy-count').textContent = `${found.length} of ${d.total} found`;
  $('#allergy-meta').textContent = `${safe} safe · ${d.items.length - safe - found.length} not tried yet`;
  $('#allergy-note').textContent = found.length > d.total ? `You've marked ${found.length}, but the trait gives ${d.total}, so one of them may be safe.`
    : found.length === d.total ? `That's all ${d.total}, so everything else should be safe.` : '';
  const q = $('#allergy-search').value.trim(), show = $('#allergy-show').value;
  const shown = d.items.filter(i => (!show || (show === 'none' ? !i.state : i.state === show)) && (!q || TextFind.has(`${i.name} ${i.shortName}`, q)));
  $('#allergy-list').innerHTML = ALLERGY_GROUPS.map(([kind, label]) => {
    const rows = shown.filter(i => i.kind === kind);
    if (!rows.length) return '';
    return `<h3>${label}</h3>${kind === 'care' ? '<p class="muted small">Try these last. Two player guides leave them out of what you can be allergic to, and one counts them.</p>' : ''}
      <div class="al-grid">${rows.map(i => `<div class="al-item ${i.state || ''}" data-id="${esc(i.id)}">${allergyPic(i)}<span class="al-name">${esc(i.name)}</span>
        <span class="al-set"><button type="button" class="al-bad" data-set="allergic" aria-pressed="${i.state === 'allergic'}">Allergic</button><button type="button" class="al-ok" data-set="safe" aria-pressed="${i.state === 'safe'}">Safe</button></span></div>`).join('')}</div>`;
  }).join('') || '<p class="muted">Nothing matches.</p>';
}

// Pressing the state an item already has puts it back to not tried.
$('#tab-allergies').addEventListener('click', async e => {
  const b = e.target.closest('button[data-set]');
  const it = b && allergyUi.data?.items.find(i => i.id === b.closest('[data-id]').dataset.id);
  if (!it) return;
  const before = it.state;
  it.state = b.dataset.set && b.dataset.set !== before ? b.dataset.set : null;
  allergyUi.marks++;
  allergyUi.saving++;
  renderAllergies();
  try { await api('/api/allergies', { method: 'POST', body: JSON.stringify({ id: it.id, state: it.state }) }); }
  catch (err) { it.state = before; renderAllergies(); toast(`Couldn't save: ${err.message}`, 'warn'); }
  allergyUi.saving--;
  onAllergiesChanged();
});
$('#allergy-search').addEventListener('input', renderAllergies);
$('#allergy-show').addEventListener('change', renderAllergies);
document.querySelector('.tabs button[data-tab="allergies"]').addEventListener('click', () => { if (allergyUi.stale) loadAllergies(); });
if (allergiesShowing()) loadAllergies();
