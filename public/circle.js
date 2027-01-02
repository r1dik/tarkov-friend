'use strict';
// Cultist circle tab. The user, Dec 28: the cheapest things to sacrifice from traders, with a flea switch, and every
// guaranteed recipe. The finding and the prices are in lib/circle.js.
const ccUi = { data: null, mode: null, timer: null, seq: 0, loaded: false, folded: false, tip: null };
const CC_BOXES = ['flea', 'now', 'barter', 'restock', 'amulet'];
const CC_GROUPS = [['item', 'Things you find or buy'], ['figurine', 'Figurines'], ['holiday', 'Holiday items'], ['container', 'Secure containers']];

const ccShowing = () => $('#tab-circle').classList.contains('active');
const ccNum = n => Math.round(n).toLocaleString('en-US');

function ccLoadSaved() {
  ccUi.loaded = true;
  let s = {};
  try { s = JSON.parse(localStorage.getItem('tf-circle')) || {}; } catch { /* starts with the boxes as the page has them */ }
  for (const k of CC_BOXES) if (k in s) $(`#cc-${k}`).checked = !!s[k];
  if (s.target) $('#cc-target').value = s.target;
  if (s.sort) $('#cc-sort').value = s.sort;
  $('#cc-repeat').open = !!s.repeatOpen;
  ccFold(!!s.folded);
}
function ccSave() {
  try { localStorage.setItem('tf-circle', JSON.stringify({ target: $('#cc-target').value, sort: $('#cc-sort').value, folded: ccUi.folded, repeatOpen: $('#cc-repeat').open, ...Object.fromEntries(CC_BOXES.map(k => [k, $(`#cc-${k}`).checked])) })); } catch { /* not remembered */ }
}

function ccFold(folded) {
  ccUi.folded = folded;
  $('#cc-once').hidden = folded;
  $('#cc-once-fold').textContent = folded ? 'Show list' : 'Hide list';
  $('#cc-once-fold').setAttribute('aria-expanded', String(!folded));
}

async function loadCircle() {
  if (!ccUi.loaded) ccLoadSaved();
  const mode = app.mode, seq = ++ccUi.seq;
  try {
    const d = await api(`/api/circle?mode=${encodeURIComponent(mode)}&target=${$('#cc-target').value}${CC_BOXES.map(k => `&${k}=${$(`#cc-${k}`).checked ? 1 : 0}`).join('')}`);
    if (seq !== ccUi.seq || app.mode !== mode) return;
    ccUi.data = d; ccUi.mode = mode;
    ccHideTip();
    ccControls(); ccRenderSets(); ccRenderRecipes();
  } catch (err) { if (seq === ccUi.seq) $('#cc-sets').innerHTML = `<p class="muted">Couldn't work out the circle: ${esc(err.message)}</p>`; }
}
function onCircleChanged() {
  if (!ccShowing()) return;
  clearTimeout(ccUi.timer);
  ccUi.timer = setTimeout(loadCircle, 300);
}

function ccControls() {
  const d = ccUi.data;
  $('#cc-mode').textContent = MODE_LABEL[d.mode] || d.mode;
  $('#cc-traders').innerHTML = d.traders.filter(t => t.max > 1).map(t => {
    const lv = d.traderLevels[t.id] || 1;
    return `<label class="trader-lv">${esc(t.name)} <select data-trader="${esc(t.id)}">${Array.from({ length: t.max }, (_, i) => `<option value="${i + 1}"${i + 1 === lv ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>`;
  }).join('');
  $('#cc-flea-note').textContent = !$('#cc-flea').checked ? '' : d.fleaShut ? "The season's flea isn't open yet, so only traders count." : d.playerLevel < d.fleaLevel ? `Your flea opens at level ${d.fleaLevel} (you're ${d.playerLevel}, set in Settings).` : '';
}

// tarkov.dev's big picture has a see-through background, so a dark gun can stand on a light tile. The small one has its own
// dark background and is only used when there's no big one.
const ccBig = i => (/-icon\.webp$/.test(i.icon || '') ? i.icon.replace(/-icon\.webp$/, '-512.webp') : i.grid || i.icon);
const ccPicture = i => (i.icon ? `<img src="${esc(ccBig(i))}" data-small="${esc(i.grid || i.icon)}" alt="" loading="lazy">` : '');
const CC_KIND = {
  sure: ['Adds up', 'good', 'Its listed value alone gets there.'],
  tried: ['Players did this', 'good', 'Players put exactly this in and got the timer for it, before update 1.4.'],
  now: ['Done on 1.4', 'good', 'A player put exactly this in after update 1.4 and got both the 6 and the 14 hour timer.'],
  guess: ['? Likely', 'some', "Its listed value alone doesn't get there. It should if guns count the way players' tests say, and that held for the one set tried since update 1.4. Nobody has shown it for this set."],
};

// Where to buy one kind of thing in a set, and what to know about it.
function ccBuy(p) {
  const d = ccUi.data;
  return p.buys.map(b => {
    const notes = [];
    if (!b.ok) notes.push(b.kind === 'flea' ? `from level ${b.playerLevel}` : b.quest ? `after the quest ${d.quests[b.quest] || 'that unlocks it'}` : "you're not there yet");
    if (b.limit && b.count > b.limit) notes.push(`sells ${b.limit} per restock, so this takes ${Math.ceil(b.count / b.limit)}`);
    if (b.full) notes.push('buy an unused one');
    const barter = b.wants ? ` barter for ${b.wants.map(w => `${w.count}× ${w.short}`).join(', ')}` : '';
    return `<div class="muted small">${b.count < p.count ? `${b.count} from ` : ''}${b.kind === 'flea' ? 'Flea' : `${esc(b.where)} ${b.level || 1}`}${esc(barter)}, ${rub(b.cost)}${p.count > 1 ? ' each' : ''}${notes.length ? ` <span class="cc-note">(${esc(notes.join('; '))})</span>` : ''}</div>`;
  }).join('');
}

function ccRenderSets() {
  const d = ccUi.data;
  const [need, what] = d.goal === 400000 ? ['400,000', 'a 25% chance at a 6 hour ritual, which brings things your quests and hideout still need, and 14 hours with better loot otherwise'] : ['350,001', 'the 14 hour ritual with better loot'];
  $('#cc-goal').textContent = `Worth ${need} or more gives ${what}.${d.target < d.goal ? ` With the amulet in, ${ccNum(d.target)} is enough.` : ''}`;
  $('#cc-sets').innerHTML = d.sets.map(s => {
    const [tag, cls, why] = CC_KIND[s.since ? 'now' : s.kind];
    const listed = s.parts.reduce((n, p) => n + p.value * p.count, 0), armor = s.parts.some(p => p.why === 'armor');
    return `<div class="trade-row cc-set" data-kind="${s.kind}">
      <div class="trade-num"><b class="cc-cost">${rub(s.cost)}</b> <span class="ac cc-tag ${cls}" title="${esc(why)}">${tag}</span>
        <div class="muted small">${s.kind === 'guess' ? `worth about ${ccNum(s.value)}? Listed: ${ccNum(listed)}` : s.kind === 'tried' ? `worth at least ${ccNum(s.value)}. Listed: ${ccNum(listed)}` : `worth ${ccNum(s.value)}`}${armor ? '. Armor may count for less or more' : ''}</div></div>
      <div class="cc-parts">${s.parts.map(p => `<div class="cc-part" data-item="${esc(p.id)}" tabindex="0"><span class="cc-tile">${ccPicture(p)}</span><div><div>${p.count}× ${esc(p.name)}</div>${ccBuy(p)}</div></div>`).join('')}</div>
    </div>`;
  }).join('') || `<p class="muted">Nothing gets there with these switches.${$('#cc-now').checked ? ' Try it with "Only what I can get now" off.' : ''}</p>`;
}

const ccTime = m => { const h = Math.floor(m / 60), r = Math.floor(m % 60); return `${h ? `${h} h ` : ''}${r ? `${r} min` : ''}`.trim(); };
const ccThings = (l, joiner = '') => l.map(i => `<span class="trade-in" data-item="${esc(i.id)}" tabindex="0">${i.icon ? `<span class="cc-tile small">${ccPicture(i)}</span>` : ''}${i.count > 1 ? `${i.count}× ` : ''}${esc(i.name)}</span>`).join(joiner);

const CC_OTHER = { regular: 'regular PvP', 'pvp-season': 'PvP season' };
function ccRecipe(r) {
  const d = ccUi.data;
  const out = r.pool ? `<span>${r.pool.pick} of these, repeats possible:</span> ${ccThings(r.pool.of)}` : r.text ? esc(r.text) : ccThings(r.out);
  const price = r.cost != null ? `${rub(r.cost)} <span class="muted small">${esc([...new Set(r.in.flatMap(i => i.at))].join(', '))}</span>` : `<span class="muted small" title="What goes in: you can't buy all of it with the boxes above">${$('#cc-flea').checked && !d.fleaShut ? "can't buy it now" : "traders don't sell it"}</span>`;
  return `<div class="trade-row cc-recipe${r.done ? ' done' : ''}${r.repeat ? ' again' : ''}" data-recipe="${r.n}">
    ${r.repeat ? '' : `<input type="checkbox" class="cc-done" data-key="${esc(r.key)}"${r.done ? ' checked' : ''} aria-label="Done: ${esc(r.in.map(i => i.name).join(' and '))}" title="I've done this one">`}
    <div class="trade-ins">${ccThings(r.in)}</div>
    <div><div class="trade-ins"><span class="muted">gives</span> ${out}</div>${(r.or || []).map(l => `<div class="trade-ins"><span class="muted">or</span> ${ccThings(l)}</div>`).join('')}${r.unsure ? `<div class="small cc-note">? ${esc(r.unsure)}</div>` : ''}${r.elsewhere && !r.done ? `<div class="small cc-note">Ticked on your ${esc(CC_OTHER[r.elsewhere])} character, so it may not work here</div>` : ''}</div>
    <div class="trade-num">${ccWorth(r)}<div class="small">${r.cost != null ? '<span class="muted">costs</span> ' : ''}${price}</div><div class="muted small">${ccTime(r.min)}</div></div>
  </div>`;
}

// What the reward sells for, and whether that beats selling what goes in.
function ccWorth(r) {
  if (!r.worth) return `<div class="muted small">${r.text ? 'reward is random' : 'nobody buys the reward'}</div>`;
  const g = r.gain, over = Math.abs(g) < 500 ? 'no gain' : g > 0 ? `you gain ${rub(g)}` : `you lose ${rub(-g)}`;
  return `<div title="What the reward sells for where you get the most right now, and what that is over selling what goes in${r.more ? '; part of it nobody buys' : ''}${r.about ? '; what you get varies, so this is a rough middle or the lower one' : ''}"><span class="muted small">sells for ${r.about ? 'about ' : ''}</span><b class="cc-worth">${rub(r.worth)}</b></div><div class="small ${g <= -500 ? 'cc-note' : g >= 500 ? 'cc-gain' : 'muted'}">${over}</div>`;
}
// Best first by what he picked; the ones nobody buys the reward of come last.
const ccSort = l => { const by = $('#cc-sort').value; return by === 'kind' ? l : [...l].sort((a, b) => (b[by] ?? -Infinity) - (a[by] ?? -Infinity) || a.n - b.n); };

function ccRenderRecipes() {
  const d = ccUi.data, q = $('#cc-search').value.trim(), can = $('#cc-buyable').checked;
  const words = r => [...r.in, ...r.out, ...(r.or || []).flat(), ...(r.pool?.of || [])].map(i => `${i.name} ${i.shortName}`).concat(r.text || '').join(' ');
  const all = d.recipes.filter(r => !r.repeat), again = d.recipes.filter(r => r.repeat);
  const fits = r => (!q || TextFind.has(words(r), q)) && (!can || r.cost != null);
  const once = all.filter(fits), rep = again.filter(fits);
  const some = (l, of) => (l.length < of.length ? `, ${l.length} shown` : '');
  $('#cc-once-count').textContent = `${all.filter(r => r.done).length} of ${all.length} done${some(once, all)}`;
  $('#cc-repeat-count').textContent = `${again.length} recipes${some(rep, again)}`;
  $('#cc-repeat-list').innerHTML = ccSort(rep).map(ccRecipe).join('') || '<p class="muted">None of these matches.</p>';
  const groups = $('#cc-sort').value === 'kind' ? CC_GROUPS.map(([g, title]) => [title, once.filter(r => r.group === g)]) : [['Rewards you can sell', ccSort(once.filter(r => r.worth))], ['Rewards nobody buys', once.filter(r => !r.worth)]];
  $('#cc-recipes').innerHTML = groups.map(([title, rows]) => {
    return rows.length ? `<h4>${title}</h4><div class="cc-list">${rows.map(ccRecipe).join('')}</div>` : '';
  }).join('') || '<p class="muted">None of these matches.</p>';
}

async function ccTick(box) {
  const mode = ccUi.mode, r = ccUi.data.recipes.find(x => x.key === box.dataset.key), done = box.checked;
  const show = v => { r.done = v; if (ccUi.data?.recipes.includes(r)) { ccRenderRecipes(); $(`.cc-done[data-key="${r.key}"]`)?.focus({ preventScroll: true }); } };
  show(done);
  try { await api('/api/circle', { method: 'POST', body: JSON.stringify({ mode, recipe: r.key, done }) }); } catch (err) { show(!done); toast(`Couldn't save that tick: ${err.message}`); }
}

// ---- the tooltip: a big picture, the full name, and where to get it
function ccTipHtml(id) {
  const d = ccUi.data, i = d.info[id];
  if (!i) return '';
  const buys = i.buys.map(b => {
    const notes = [];
    if (!b.ok) notes.push(b.kind === 'flea' ? `from level ${b.playerLevel}` : b.quest ? `after the quest ${b.quest}` : 'trader level too low');
    if (b.limit) notes.push(`${b.limit} per restock`);
    const what = b.kind === 'barter' ? `barter: ${b.wants.map(w => `${w.count}× ${w.short}`).join(', ')}` : '';
    return `<div${b.ok ? '' : ' class="muted"'}>${b.kind === 'flea' ? 'Flea' : `${esc(b.where)} ${b.level || 1}`}${what ? ` ${esc(what)}` : ''}${b.price ? `, ${what ? 'about ' : ''}${rub(b.price)}` : ''}${notes.length ? ` <span class="small muted">(${esc(notes.join('; '))})</span>` : ''}</div>`;
  }).join('');
  const none = i.noFlea ? "No trader sells it, and it can't be bought on the flea." : d.fleaShut ? "No trader sells it, and the season's flea isn't open yet." : 'No trader sells it, and nobody has it on the flea right now.';
  return `<span class="cc-tile big">${ccPicture(i)}</span><b>${esc(i.name)}</b>${i.short && i.short !== i.name ? `<div class="muted small">In your stash: ${esc(i.short)}</div>` : ''}
    <div class="cc-tip-buy">${buys || `<span class="muted">${none}</span>`}</div>${i.sell ? `<div class="muted small">Sells to ${esc(i.sell.where)} for ${rub(i.sell.price)}</div>` : ''}`;
}
function ccShowTip(el) {
  if (ccUi.tip === el || !ccUi.data) return;
  const html = ccTipHtml(el.dataset.item), tip = $('#cc-tip');
  if (!html) return ccHideTip();
  ccUi.tip = el;
  tip.innerHTML = html; tip.hidden = false;
  // Beside the item: under it, or above it when there's no room below; never past the window's edge.
  const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect(), gap = 8;
  const top = r.bottom + gap + t.height <= innerHeight ? r.bottom + gap : r.top - gap - t.height;
  tip.style.top = `${Math.max(gap, Math.min(top, innerHeight - t.height - gap))}px`;
  tip.style.left = `${Math.max(gap, Math.min(r.left, innerWidth - t.width - gap))}px`;
}
function ccHideTip() { ccUi.tip = null; $('#cc-tip').hidden = true; }
{
  const tab = $('#tab-circle'), at = e => e.target.closest?.('[data-item]');
  // mousemove, not mouseover: after a scroll the item is back at the next small move.
  tab.addEventListener('mousemove', e => { const el = at(e); if (el) ccShowTip(el); else if (ccUi.tip) ccHideTip(); });
  tab.addEventListener('mouseleave', ccHideTip);
  tab.addEventListener('focusin', e => { const el = at(e); if (el) ccShowTip(el); });
  tab.addEventListener('focusout', ccHideTip);
  tab.addEventListener('click', e => { const el = at(e); if (el) ccShowTip(el); }); // a tap on a phone
  tab.addEventListener('scroll', ccHideTip, { passive: true });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && ccUi.tip) ccHideTip(); });
  // No big picture there: the small one, once.
  tab.addEventListener('error', e => { const i = e.target; if (i.dataset?.small && i.getAttribute('src') !== i.dataset.small) { i.closest('.cc-tile')?.classList.add('small-pic'); i.src = i.dataset.small; } }, true);
  tab.addEventListener('change', e => { if (e.target.matches('.cc-done')) ccTick(e.target); });
}
$('#cc-once-fold').addEventListener('click', () => { ccFold(!ccUi.folded); ccSave(); });
$('#cc-repeat').addEventListener('toggle', () => { if (ccUi.loaded) ccSave(); });

$('#cc-traders').addEventListener('change', async e => {
  const sel = e.target.closest('select[data-trader]');
  if (!sel) return;
  await api('/api/trades/traders', { method: 'POST', body: JSON.stringify({ mode: app.mode, levels: { [sel.dataset.trader]: Number(sel.value) } }) });
  loadCircle();
});
for (const id of ['#cc-target', ...CC_BOXES.map(k => `#cc-${k}`)]) $(id).addEventListener('change', () => { ccSave(); loadCircle(); });
$('#cc-search').addEventListener('input', () => { if (ccUi.data) ccRenderRecipes(); });
$('#cc-sort').addEventListener('change', () => { ccSave(); if (ccUi.data) ccRenderRecipes(); });
$('#cc-buyable').addEventListener('change', () => { if (ccUi.data) ccRenderRecipes(); });
document.querySelector('.tabs button[data-tab="circle"]').addEventListener('click', loadCircle); // prices move
if (ccShowing()) loadCircle();
