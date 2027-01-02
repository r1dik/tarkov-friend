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
  const skip = /fence|btr|lightkeeper|taran|voevoda/i; // no barters at a loyalty level worth setting
  $('#trades-traders').innerHTML = d.traders.filter(t => d.rows.some(r => r.whereId === t.id) && !skip.test(t.key || t.name)).map(t => {
    const lv = d.traderLevels[t.id] || 1;
    const opts = Array.from({ length: Math.max(1, t.max) }, (_, i) => `<option value="${i + 1}"${i + 1 === lv ? ' selected' : ''}>${i + 1}</option>`).join('');
    return `<label class="trader-lv">${esc(t.name)} <select data-trader="${esc(t.id)}">${opts}</select></label>`;
  }).join('');
}

// "2× ", "0.66× " (part of a water filter), nothing for one.
const tradeCount = n => (n === 1 ? '' : `${Math.round(n * 100) / 100}× `);

// A quest the sources don't agree on, or one the quest list doesn't have yet ("?" as on the map's extracts).
function tradeMaybe(q) {
  if (!q) return '';
  return ` · ${q.name ? (q.listed ? `may need quest ${esc(q.name)} (?)` : `after quest ${esc(q.name)}, which your quest list doesn't have`) : 'may need a quest first (?)'}`;
}

function tradeDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h} h${m ? ' ' + m + ' min' : ''}` : `${m} min`;
}

// What in the filters above the list keeps a trade out of it.
function tradeHidden(r, { kind, now, solid }) {
  return [kind && r.kind !== kind ? `it's a ${r.kind}` : '', now && !r.available ? `needs ${r.needs.join(' and ')}` : '', solid && r.out.thin ? 'the result has few flea offers' : ''].filter(Boolean);
}

function renderTrades() {
  const d = tradesUi.data;
  if (!d) return;
  $('#trades-mode').textContent = MODE_LABEL[d.mode] || d.mode;
  const kind = $('#trades-kind').value, now = $('#trades-now').checked, sort = $('#trades-sort').value, solid = $('#trades-solid').checked;
  const q = $('#trades-search').value.trim();
  // While the season's flea is shut most inputs have no price, so those trades are listed too, after the priced ones.
  // So are crafts that fill up a used item, and with a search every trade that matches.
  const noPrice = r => r.profit == null && !r.refill && !(d.fleaShut && r.value != null) && !q;
  const found = r => !q || [r.out.name, r.out.shortName, r.where, ...r.needs, ...r.inputs.flatMap(i => [i.name, i.shortName])].some(s => TextFind.has(s, q));
  const match = d.rows.filter(r => found(r) && !noPrice(r)), why = new Map(match.map(r => [r, tradeHidden(r, { kind, now, solid })]));
  const rows = match.filter(r => !why.get(r).length), away = q ? match.filter(r => why.get(r).length) : [];
  tradesUi.away = away;
  const key = r => (sort === 'hour' ? (r.perHour ?? (r.kind === 'barter' ? r.profit : -Infinity)) : sort === 'saves' ? (r.saves ?? -Infinity) : r.profit);
  rows.sort((a, b) => (b.profit != null) - (a.profit != null) || (a.profit != null ? key(b) - key(a) : b.value - a.value));
  const shown = rows.slice(0, 150);
  const html = shown.map(r => {
    const ins = r.inputs.map(i => {
      const more = [i.tool && 'tool', i.used && 'a used one', i.quest && 'quest item', i.minLevel && `level ${i.minLevel} or higher`].filter(Boolean).join(', ');
      const buy = i.buyLocked ? (/^a quest/.test(i.buyLocked) ? `needs ${i.buyLocked}` : `sold at ${i.buyLocked}`) : '';
      const title = `${i.name}${i.tool ? ' (tool, not used up)' : ''}${i.buy ? ` · ${tradeRub(i.buy)} at ${i.buyLocked || i.buyAt}` : ''}`;
      return `<span class="trade-in${i.tool ? ' tool' : ''}" title="${esc(title)}">${i.icon ? `<img src="${esc(i.icon)}" alt="" loading="lazy">` : ''}${tradeCount(i.count)}${esc(i.label || i.shortName || i.name)}${more ? ` (${esc(more)})` : ''}${buy && !i.tool ? ` <span class="muted small">(${esc(buy)})</span>` : ''}</span>`;
    }).join('');
    const extra = r.kind === 'craft' ? `${tradeRub(r.perHour)}/h · ${tradeDuration(r.seconds)}` : (r.saves != null ? `${tradeRub(Math.abs(r.saves))} ${r.saves >= 0 ? 'less' : 'more'} than buying it` : '');
    const sells = `sells ${tradeRub(r.value)}${r.out.sellTo ? ' to ' + esc(r.out.sellTo) : ''}`;
    const no = r.unpriced.slice(0, 3).join(', ') + (r.unpriced.length > 3 ? ` +${r.unpriced.length - 3} more` : '');
    const time = r.kind === 'craft' ? `<div class="muted small">${tradeDuration(r.seconds)}</div>` : '';
    const num = r.refill ? `<div class="trade-num">${r.saves != null ? `<span class="${r.saves >= 0 ? 'gain' : 'loss'}">${tradeRub(Math.abs(r.saves))}</span><div class="muted small">${r.saves >= 0 ? 'less' : 'more'} than buying a new one</div>` : ''}
        <div class="muted small">fills up one you've used${r.unpriced.length ? ` · nobody sells ${esc(no)} right now` : ` · costs ${tradeRub(r.cost)}`} · a new one ${sells}</div>${time}</div>`
      : r.profit == null ? `<div class="trade-num">${r.value != null ? `<span>${tradeRub(r.value)}</span><div class="muted small">what it sells for${r.out.sellTo ? ' to ' + esc(r.out.sellTo) : ''}</div>` : '<div class="muted small">the result has no price</div>'}${r.unpriced.length ? `<div class="muted small">nobody sells ${esc(no)} right now, so what it costs isn't known</div>` : ''}${time}</div>`
      : `<div class="trade-num"><span class="${r.profit >= 0 ? 'gain' : 'loss'}">${tradeRub(r.profit)}</span>
        <div class="muted small">costs ${tradeRub(r.cost)} · ${sells}</div><div class="muted small">${extra}</div>${r.kind === 'craft' && !r.inputs.length ? '<div class="muted small">with one graphics card, more make it faster; fuel isn\'t counted</div>' : ''}${r.out.thin ? '<div class="muted small">few flea offers, the price may not hold</div>' : ''}</div>`;
    return `<div class="trade-row${r.available ? '' : ' locked'}">
      <div class="trade-out">${r.out.icon ? `<img src="${esc(r.out.icon)}" alt="" loading="lazy">` : ''}<div><b>${tradeCount(r.out.count)}${esc(r.out.name)}</b>
        <div class="muted small">${esc(r.where)} ${r.level}${r.kind === 'barter' && r.buyLimit ? ` · limit ${r.buyLimit}` : ''}${r.needs.length ? ` · needs ${esc(r.needs.join(', '))}` : ''}${tradeMaybe(r.maybeQuest)}</div></div></div>
      <div class="trade-ins">${ins}</div>
      ${num}
    </div>`;
  }).join('');
  const unpriced = d.rows.filter(r => (!kind || r.kind === kind) && (!now || r.available) && noPrice(r)).length;
  $('#trades-meta').textContent = [
    `${rows.length} ${now ? 'you can do now' : 'in all'}${rows.length > shown.length ? `, best ${shown.length} shown` : ''}`,
    unpriced ? `${unpriced} left out with no price for an input or the result (a search finds them)` : '',
    d.fleaShut ? "the season's flea isn't open yet, so only trader prices count" : d.fleaLocked ? `the flea opens at level ${d.fleaLevel}, so only trader prices count for now` : '',
    !d.hideoutSet ? 'set your stations on the Hideout tab to see crafts' : '',
    rows.length && away.length ? `${away.length} more match${away.length === 1 ? 'es' : ''} but ${away.length === 1 ? 'is' : 'are'} hidden by the filters` : '',
    d.error || '',
  ].filter(Boolean).join(' · ');
  // A search that finds only trades the filters hide says which, and why.
  const first = away.slice(0, 8), one = away.length === 1;
  const hidden = first.length && `<div class="trades-away"><p>${one ? 'One trade matches, but the filters hide it' : `${away.length} trades match, but the filters hide them`}:</p>
    <ul>${first.map(r => `<li><b>${esc(r.out.name)}</b> <span class="muted">(${r.kind} at ${esc(r.where)} ${r.level}${r.inputs.length ? `, for ${esc(r.inputs.map(i => tradeCount(i.count) + (i.label || i.shortName || i.name)).join(' + '))}` : ''}): ${esc(why.get(r).join(', '))}</span></li>`).join('')}${away.length > first.length ? `<li class="muted">and ${away.length - first.length} more</li>` : ''}</ul>
    <button type="button" id="trades-show">Show ${one ? 'it' : 'them'}</button></div>`;
  $('#trades-list').innerHTML = html || hidden || (q ? `<p class="muted">No craft or barter uses or gives "${esc(q)}" for this character. The list is tarkov.dev's, and a guide can still show a trade that a game update has changed.</p>`
    : '<p class="muted">Nothing to show with these filters.</p>');
}

// "Show them": takes off only the filters that hide what the search found.
$('#trades-list').addEventListener('click', e => {
  if (!e.target.closest('#trades-show')) return;
  const on = { kind: $('#trades-kind'), now: $('#trades-now'), solid: $('#trades-solid') };
  const hit = tradesUi.away || [];
  if (hit.some(r => on.kind.value && r.kind !== on.kind.value)) on.kind.value = '';
  if (hit.some(r => !r.available)) on.now.checked = false;
  if (hit.some(r => r.out.thin)) on.solid.checked = false;
  renderTrades();
});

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
