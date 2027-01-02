'use strict';
// Ammo tab: every round of one caliber with damage, penetration, armor classes and the cheapest
// place to buy it for this character. The user, Dec 18: picked "Ammo chart by caliber".
const ammoUi = { data: null, mode: null, stale: true, sort: 'pen', dir: -1 };

function ammoShowing() { return $('#tab-ammo').classList.contains('active'); }

async function loadAmmo() {
  const mode = app.mode;
  try {
    const d = await api(`/api/ammo?mode=${encodeURIComponent(mode)}`);
    if (app.mode !== mode) return;
    ammoUi.data = d; ammoUi.mode = mode; ammoUi.stale = false;
    const sel = $('#ammo-caliber'), keep = sel.value || localStorage.getItem('tf-ammo-caliber') || 'Caliber556x45NATO';
    sel.innerHTML = d.calibers.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${c.count})</option>`).join('');
    sel.value = d.calibers.some(c => c.id === keep) ? keep : (d.calibers[0]?.id || '');
    renderAmmo();
  } catch (err) { $('#ammo-table').innerHTML = `<p class="muted">Couldn't load ammo: ${esc(err.message)}</p>`; }
}

function onAmmoChanged() {
  ammoUi.stale = true;
  if (ammoShowing()) loadAmmo();
}

const AMMO_COLS = [
  ['name', 'Round'], ['damage', 'Damage'], ['pen', 'Pen'], ['armorDamage', 'Armor dmg'], ['frag', 'Frag'], ['speed', 'Speed'],
  ['beats', 'Armor class 1–6'], ['price', 'Cheapest'],
];

function ammoSortValue(r, key) {
  if (key === 'name') return (r.shortName || r.name || '').toLowerCase();
  if (key === 'price') return r.buy ? r.buy.price : Infinity;
  if (key === 'damage') return r.damage * (r.projectiles || 1);
  return r[key] ?? -Infinity;
}

function renderAmmo() {
  const d = ammoUi.data;
  if (!d) return;
  $('#ammo-mode').textContent = MODE_LABEL[d.mode] || d.mode;
  const cal = $('#ammo-caliber').value;
  const buyable = $('#ammo-buyable').checked;
  const rows = d.rows.filter(r => r.caliber === cal && (!buyable || r.buy));
  rows.sort((a, b) => {
    const x = ammoSortValue(a, ammoUi.sort), y = ammoSortValue(b, ammoUi.sort);
    return (x < y ? -1 : x > y ? 1 : 0) * (ammoUi.sort === 'name' || ammoUi.sort === 'price' ? -ammoUi.dir : ammoUi.dir);
  });
  const head = AMMO_COLS.map(([k, label]) => `<th data-sort="${k}" class="${ammoUi.sort === k ? 'sorted' : ''}">${label}${ammoUi.sort === k ? (ammoUi.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`).join('');
  const body = rows.map(r => {
    const dmg = r.projectiles > 1 ? `${r.damage} × ${r.projectiles}` : String(r.damage);
    const classes = r.classes.map((c, i) => `<span class="ac ${c}" title="Class ${i + 1}: ${c === 'good' ? 'gets through' : c === 'some' ? 'sometimes' : 'rarely'}">${i + 1}</span>`).join('');
    let buy = '<span class="muted">No trader sells it</span>';
    if (r.buy) buy = `₽${Math.round(r.buy.price).toLocaleString('en-US')} <span class="muted">${esc(r.buy.where)}${r.buy.level ? ' ' + r.buy.level : ''}</span>`;
    else if (r.later) buy = `<span class="muted">₽${Math.round(r.later.price).toLocaleString('en-US')} at ${esc(r.later.where)} ${r.later.level || ''}${r.later.quest ? ' after a quest' : ''}</span>`;
    if (r.fleaLocked && r.fleaPrice && !r.noFlea) buy += ` <span class="muted small">(flea ₽${Math.round(r.fleaPrice).toLocaleString('en-US')} at level ${d.fleaLevel})</span>`;
    return `<tr><td><div class="ammo-name">${r.icon ? `<img src="${esc(r.icon)}" alt="" loading="lazy">` : ''}<span>${esc(r.shortName || r.name)}${r.tracer ? ' <span class="muted small">tracer</span>' : ''}</span></div></td>
      <td>${dmg}</td><td><b>${r.pen}</b></td><td>${r.armorDamage}</td><td>${Math.round(r.frag * 100)}%</td><td>${r.speed ? r.speed + ' m/s' : '–'}</td>
      <td><div class="ac-cell">${classes}</div></td><td>${buy}</td></tr>`;
  }).join('');
  $('#ammo-table').innerHTML = rows.length ? `<table class="ammo"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
    : '<p class="muted">No rounds to show for this caliber.</p>';
  $('#ammo-meta').textContent = d.error ? d.error : '';
}

$('#ammo-caliber').addEventListener('change', () => { localStorage.setItem('tf-ammo-caliber', $('#ammo-caliber').value); renderAmmo(); });
$('#ammo-buyable').addEventListener('change', renderAmmo);
$('#ammo-table').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]');
  if (!th) return;
  const k = th.dataset.sort;
  ammoUi.dir = ammoUi.sort === k ? -ammoUi.dir : -1;
  ammoUi.sort = k;
  renderAmmo();
});
document.querySelector('.tabs button[data-tab="ammo"]').addEventListener('click', loadAmmo); // prices and the flea lock may have moved
if (ammoShowing()) loadAmmo();
