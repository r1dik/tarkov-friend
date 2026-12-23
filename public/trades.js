'use strict';
// Crafts tab: hideout crafts and trader barters with what each earns at today's prices, using this
// character's station levels, trader levels and quests. The user, Dec 18: picked "Profitable crafts and barters".
const tradesUi = { data: null, mode: null, stale: true, timer: null };

function tradesShowing() { return $('#tab-trades').classList.contains('active'); }

async function loadTrades() {
  const mode = app.mode;
  try {
    const d = await api(`/api/trades?mode=${encodeURIComponent(mode)}`);
    if (app.mode !== mode) return;
    tradesUi.data = d; tradesUi.mode = mode; tradesUi.stale = false;
    renderTraderLevels();
    renderTrades();
  } catch (err) { $('#trades-list').innerHTML = `<p class="muted">Couldn't load crafts and barters: ${esc(err.message)}</p>`; }
}

function onTradesChanged() {
  tradesUi.stale = true;
  if (!tradesShowing()) return;
  clearTimeout(tradesUi.timer);
  tradesUi.timer = setTimeout(loadTrades, 300);
}

const tradeRub = n => (n == null ? '–' : `${n < 0 ? '−' : ''}₽${Math.abs(Math.round(n)).toLocaleString('en-US')}`);

function renderTraderLevels() {
  const d = tradesUi.data;
  const skip = /fence|ref|btr|lightkeeper|taran|voevoda/i; // no barters at a loyalty level worth setting
  $('#trades-traders').innerHTML = d.traders.filter(t => d.rows.some(r => r.whereId === t.id) && !skip.test(t.key || t.name)).map(t => {
    const lv = d.traderLevels[t.id] || 1;
    const opts = Array.from({ length: Math.max(1, t.max) }, (_, i) => `<option value="${i + 1}"${i + 1 === lv ? ' selected' : ''}>${i + 1}</option>`).join('');
    return `<label class="trader-lv">${esc(t.name)} <select data-trader="${esc(t.id)}">${opts}</select></label>`;
  }).join('');
}

function tradeDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} h${m ? ' ' + m + ' min' : ''}` : `${m} min`;
}

function renderTrades() {
  const d = tradesUi.data;
  if (!d) return;
  $('#trades-mode').textContent = MODE_LABEL[d.mode] || d.mode;
  const kind = $('#trades-kind').value, now = $('#trades-now').checked, sort = $('#trades-sort').value, solid = $('#trades-solid').checked;
  const q = $('#trades-search').value.trim().toLowerCase();
  let rows = d.rows.filter(r => (!kind || r.kind === kind) && (!now || r.available) && r.profit != null && (!solid || !r.out.thin));
  if (q) rows = rows.filter(r => [r.out.name, r.out.shortName, r.where, ...r.inputs.map(i => i.name)].some(s => (s || '').toLowerCase().includes(q)));
  const key = r => (sort === 'hour' ? (r.perHour ?? (r.kind === 'barter' ? r.profit : -Infinity)) : sort === 'saves' ? (r.saves ?? -Infinity) : r.profit);
  rows.sort((a, b) => key(b) - key(a));
  const shown = rows.slice(0, 150);
  const html = shown.map(r => {
    const ins = r.inputs.map(i => `<span class="trade-in${i.tool ? ' tool' : ''}" title="${esc(i.name)}${i.tool ? ' (tool, not used up)' : ''}${i.buy ? ` · ${tradeRub(i.buy)} at ${esc(i.buyLocked || i.buyAt)}` : ''}">${i.icon ? `<img src="${esc(i.icon)}" alt="" loading="lazy">` : ''}${i.count > 1 ? i.count + '× ' : ''}${esc(i.shortName || i.name)}${i.tool ? ' (tool)' : i.buyLocked ? ` <span class="muted small">(${esc(/^a quest/.test(i.buyLocked) ? `needs ${i.buyLocked}` : `sold at ${i.buyLocked}`)})</span>` : ''}</span>`).join('');
    const extra = r.kind === 'craft' ? `${tradeRub(r.perHour)}/h · ${tradeDuration(r.seconds)}` : (r.saves != null ? `${tradeRub(Math.abs(r.saves))} ${r.saves >= 0 ? 'less' : 'more'} than buying it` : '');
    return `<div class="trade-row${r.available ? '' : ' locked'}">
      <div class="trade-out">${r.out.icon ? `<img src="${esc(r.out.icon)}" alt="" loading="lazy">` : ''}<div><b>${r.out.count > 1 ? r.out.count + '× ' : ''}${esc(r.out.name)}</b>
        <div class="muted small">${esc(r.where)} ${r.level}${r.kind === 'barter' && r.buyLimit ? ` · limit ${r.buyLimit}` : ''}${r.needs.length ? ` · needs ${esc(r.needs.join(', '))}` : ''}</div></div></div>
      <div class="trade-ins">${ins}</div>
      <div class="trade-num"><span class="${r.profit >= 0 ? 'gain' : 'loss'}">${tradeRub(r.profit)}</span>
        <div class="muted small">costs ${tradeRub(r.cost)} · sells ${tradeRub(r.value)}${r.out.sellTo ? ' to ' + esc(r.out.sellTo) : ''}</div><div class="muted small">${extra}</div>${r.kind === 'craft' && !r.inputs.length ? '<div class="muted small">fuel and what the station runs on aren\'t counted</div>' : ''}${r.out.thin ? '<div class="muted small">few flea offers, the price may not hold</div>' : ''}</div>
    </div>`;
  }).join('');
  const unpriced = d.rows.filter(r => (!kind || r.kind === kind) && (!now || r.available) && r.profit == null).length;
  $('#trades-meta').textContent = [
    `${rows.length} ${now ? 'you can do now' : 'in all'}${rows.length > shown.length ? `, best ${shown.length} shown` : ''}`,
    unpriced ? `${unpriced} left out with no price for an input or the result` : '',
    d.fleaLocked ? `the flea opens at level ${d.fleaLevel}, so only trader prices count for now` : '',
    !d.hideoutSet ? 'set your stations on the Hideout tab to see crafts' : '',
    d.error || '',
  ].filter(Boolean).join(' · ');
  $('#trades-list').innerHTML = html || '<p class="muted">Nothing to show with these filters.</p>';
}

$('#trades-traders').addEventListener('change', async e => {
  const sel = e.target.closest('select[data-trader]');
  if (!sel) return;
  await api('/api/trades/traders', { method: 'POST', body: JSON.stringify({ mode: app.mode, levels: { [sel.dataset.trader]: Number(sel.value) } }) });
  loadTrades();
});
for (const id of ['#trades-kind', '#trades-now', '#trades-sort', '#trades-solid']) $(id).addEventListener('change', renderTrades);
$('#trades-search').addEventListener('input', renderTrades);
document.querySelector('.tabs button[data-tab="trades"]').addEventListener('click', loadTrades); // prices move
if (tradesShowing()) loadTrades();
