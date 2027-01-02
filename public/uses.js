'use strict';
// Item uses tab: search an item and see everything it's for on this character, and what of it he still needs.
// The user, Jan 1 2027: "can we add a tab that you can search an item and it tells you everything its for, hideout,
// quests, crafts, barters everything".
const usesUi = { id: null, data: null, found: null, mode: null, seq: 0, findSeq: 0, timer: null, stale: true, told: {} };
const usesShowing = () => $('#tab-uses').classList.contains('active');
const usesN = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const usesTimes = n => (n === 1 ? '' : `${(Math.round(n * 100) / 100).toLocaleString('en-US')}× `);
const usesAnd = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);

// ---- finding an item
async function findUses() {
  const q = $('#uses-search').value.trim(), seq = ++usesUi.findSeq, mode = app.mode;
  if (q.length < 2) { usesUi.found = null; renderUsesFound(); return; }
  try {
    const d = await api(`/api/uses?mode=${encodeURIComponent(mode)}&q=${encodeURIComponent(q)}`);
    if (seq !== usesUi.findSeq || app.mode !== mode) return;
    usesUi.found = d;
    renderUsesFound();
    if (d.items.length && !d.items.some(i => i.id === usesUi.id)) openUses(d.items[0].id);
  } catch (err) { if (seq === usesUi.findSeq) $('#uses-found').innerHTML = `<p class="muted">Couldn't search: ${esc(err.message)}</p>`; }
}

const USES_KINDS = [['quests', 'quest'], ['hideout', 'hideout level'], ['crafts', 'craft'], ['barters', 'barter'], ['circle', 'circle recipe']];
function usesCount(u) {
  const more = u.places + u.jobs;
  return [...USES_KINDS.filter(([k]) => u[k]).map(([k, one]) => usesN(u[k], one)), ...(more ? [usesN(more, 'other use')] : [])].join(' · ');
}

function renderUsesFound() {
  const d = usesUi.found, box = $('#uses-found');
  box.hidden = !d;
  if (!d) return;
  box.innerHTML = d.items.length ? `<div class="muted small">${d.total > d.items.length ? `Best ${d.items.length} of ${d.total} matches` : usesN(d.total, 'match', 'matches')}</div>${d.items.map(i => `
    <button type="button" class="uses-hit${i.id === usesUi.id ? ' on' : ''}" data-uses="${esc(i.id)}" aria-pressed="${i.id === usesUi.id}">${usesPicture(i)}
      <span><b>${esc(i.name)}</b><small>${usesCount(i.uses) || (i.type ? `${esc(i.type)}, in no list` : 'In no list')}</small></span></button>`).join('')}`
    : `<p class="muted">No item is called "${esc(d.q)}". Try a part of its name, or the short name it has in your stash.</p>`;
}

// Big pictures, as in the Cultist circle tab: tarkov.dev's small ones are hard to make out.
const usesBig = i => (/-icon\.webp$/.test(i.icon || '') ? i.icon.replace(/-icon\.webp$/, '-512.webp') : i.grid || i.icon);
const usesPicture = (i, cls = 'small') => `<span class="cc-tile ${cls}">${i.icon ? `<img src="${esc(usesBig(i))}" data-small="${esc(i.grid || i.icon)}" alt="" loading="lazy">` : ''}</span>`;
const usesItem = (i, count = i.count) => `<button type="button" class="uses-link" data-uses="${esc(i.id)}" title="See what it's for">${usesPicture(i)}<span>${usesTimes(count)}${esc(i.name)}</span></button>`;

// ---- one item
async function openUses(id, { quiet = false } = {}) {
  const seq = ++usesUi.seq, mode = app.mode, fresh = id !== usesUi.id, told = usesUi.told = {}; // told: counts changed while this is on its way
  usesUi.id = id;
  for (const b of document.querySelectorAll('#uses-found .uses-hit')) { const on = b.dataset.uses === id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  if (fresh && !quiet) $('#uses-item').classList.add('loading');
  try {
    const d = await api(`/api/uses?mode=${encodeURIComponent(mode)}&id=${encodeURIComponent(id)}`);
    if (seq !== usesUi.seq || app.mode !== mode) return;
    usesTakeCounts(d, told);
    usesTakeCounts(d, Object.fromEntries([d.item.id, ...d.want.shared.map(s => s.id)].filter(x => Counts.of(mode, x) !== undefined).map(x => [x, Counts.of(mode, x)])));
    Object.assign(usesUi, { data: d, mode, stale: false });
    localStorage.setItem('tf-uses', id);
    renderUses({ keep: !fresh });
  } catch (err) {
    if (seq !== usesUi.seq) return;
    usesUi.data = null;
    $('#uses-item').innerHTML = `<p class="muted">Couldn't load what it's for: ${esc(err.message)}</p>`;
  } finally { if (seq === usesUi.seq) $('#uses-item').classList.remove('loading'); }
}

// Where a quest stands: [words, colour, order, counts as of use now].
function usesQuestState(q) {
  if (q.status === 'active') return ['Started', 'good', 0, true];
  if (q.status === 'done') return ['Done', 'over', 8, false];
  if (q.status === 'failed') return ['Failed', 'over', 9, false];
  const t = app.tasks.find(x => x.id === q.taskId), seen = loyaltySeen();
  if (!t) return ['Not started', 'later', 5, false];
  if (isAvailable(t, seen)) return ['You can take it', 'now', 1, true];
  if (t.hiddenUnlock && couldTake(t, seen)) return ['Maybe open', 'now', 2, true];
  const why = [], first = (t.taskRequirements || []).filter(r => !needMet(r)).map(r => app.tasks.find(x => x.id === r.task?.id)?.name).filter(Boolean);
  if (first.length) why.push(`after ${first[0]}${first.length > 1 ? ` and ${first.length - 1} more` : ''}`);
  if ((t.minPlayerLevel || 0) > (profile().playerLevel || 1)) why.push(`from level ${t.minPlayerLevel}`);
  for (const r of t.traderRequirements || []) if (r.type === 'level' && r.value > (seen[r.trader] || 1)) why.push(`${r.trader} ${r.value}`);
  return ['Later', 'later', 4, false, why.length > 2 ? `${why.slice(0, 2).join(', ')} and more` : why.join(', ')];
}

const USES_DO = { 'hand in': 'Hand in', plant: 'Plant', find: 'Find' };
function usesStep(s) {
  const any = s.any ? `any of ${s.any.count}: ${s.any.names.map(esc).join(', ')}${s.any.count > s.any.names.length ? ` and ${s.any.count - s.any.names.length} more` : ''}` : '';
  const on = s.maps?.length ? ` on ${esc(usesAnd(s.maps))}` : '';
  const more = [s.level && `level ${s.level} or higher`, s.minDur && s.maxDur ? `durability ${s.minDur} to ${s.maxDur}` : s.minDur ? `durability ${s.minDur} or more` : s.maxDur ? `durability ${s.maxDur} or less` : '', s.optional && 'optional', s.ask && 'one guide only (?)'].filter(Boolean);
  const tail = `${more.length ? ` <span class="muted">(${more.join('; ')})</span>` : ''}${any ? `<small class="muted">${s.what === 'key' ? 'Or ' : ''}${any}</small>` : ''}`;
  if (USES_DO[s.what]) return `${USES_DO[s.what]} <b>${s.count}</b>${s.fir ? ' <span class="fir">FIR</span>' : ''}${s.words ? ` <span class="muted">(${esc(s.words)})</span>` : ''}${tail}`;
  const said = s.text ? esc(s.text) : '';
  if (s.what === 'key') return `Opens a door for it${on}${tail}`;
  if (s.what === 'mark') return `Place <b>${s.count}</b> to mark ${s.count === 1 ? 'a spot' : 'spots'}${on}${tail}`;
  if (s.what === 'sell') return `${s.count ? `Sell <b>${s.count}</b>. ` : ''}${said}${tail}`;
  return `${{ use: '', build: 'Build it: ', part: 'Goes on the gun: ', gun: 'Use it: ', mod: 'Have it on the gun: ', wear: 'Wear it: ' }[s.what] || ''}${said}${tail}`;
}

const USES_WHY = { 'Maybe open': "tarkov.dev doesn't say what unlocks this quest, so the app can't tell if you can take it" };
const usesTag = (words, cls) => `<span class="uses-tag ${cls}"${USES_WHY[words] ? ` title="${USES_WHY[words]}"` : ''}>${esc(words)}</span>`;
const usesRow = (tag, body, { over = false, kind = '' } = {}) => `<div class="uses-row${over ? ' over' : ''}"${kind ? ` data-kind="${kind}"` : ''}>${tag}<div class="uses-what">${body}</div></div>`;
// A long list folds after the first few.
function usesSection(title, rows, { cap = 8, note = '' } = {}) {
  if (!rows.length) return '';
  const rest = rows.length > cap + 1 ? rows.slice(cap) : [];
  return `<section class="uses-sec"><h3>${title} <span class="muted">${rows.length}</span></h3>${rows.slice(0, rest.length ? cap : rows.length).join('')}${rest.length ? `<details><summary>Show ${rest.length} more</summary>${rest.join('')}</details>` : ''}${note}</section>`;
}

function usesTrade(t) {
  const maybe = typeof tradeMaybe === 'function' ? tradeMaybe(t.maybeQuest) : '';
  const how = t.mine.map(i => (i.used ? 'takes a used one and fills it up' : i.tool ? `needs ${i.count === 1 ? 'one' : i.count} as a tool, and you get it back` : `takes <b>${(Math.round(i.count * 100) / 100).toLocaleString('en-US')}</b>${i.minLevel ? ` of level ${i.minLevel} or higher` : ''}`)).join(', ');
  const time = t.seconds && typeof tradeDuration === 'function' ? ` · ${tradeDuration(t.seconds)}` : '';
  const others = t.others.length ? `<div class="uses-with"><span class="muted">${t.mine.length ? 'with' : 'takes'}</span> ${t.others.map(i => (i.quest ? `<span>${usesTimes(i.count)}${esc(i.name)} (quest item)</span>` : `<button type="button" class="uses-name" data-uses="${esc(i.id)}" title="${esc(i.name)}: see what it's for">${usesTimes(i.count)}${esc(i.name)}${i.tool ? ' (tool)' : ''}</button>`)).join('')}</div>` : '';
  return usesRow(usesTag(t.available ? 'You can now' : `Needs ${t.needs.join(' and ')}`, t.available ? 'good' : 'later'),
    `${usesItem(t.out)}<div class="small">${esc(t.where)} ${t.level}${how ? ` · ${how}` : ''}${time}${t.buyLimit ? ` · limit ${t.buyLimit}` : ''}${maybe}</div>${others}`, { kind: t.kind });
}

function usesCircle(r) {
  const out = r.pool ? `${r.pool.pick} of: ${esc(r.pool.names.join(', '))}` : r.text ? esc(r.text) : r.out.map(i => usesItem(i)).join('');
  return usesRow(usesTag(r.done ? 'Done' : r.repeat ? 'Repeatable' : 'One time', r.done ? 'over' : 'now'),
    `<div class="uses-with"><span class="muted">gives</span> ${out}</div><div class="small">Put in ${r.in.map(i => `${usesTimes(i.count)}${esc(i.name)}`).join(' + ')}, nothing else</div>${r.unsure ? `<div class="small cc-note">? ${esc(r.unsure)}</div>` : ''}`, { over: r.done, kind: 'circle' });
}

function usesPlace(p, n) {
  const show = p.spots ? ` <button type="button" class="uses-map" data-place="${n}">Show on the map</button>` : '';
  const who = p.scav ? 'Scav extract' : 'Extract';
  const body = p.kind === 'door' ? `Opens ${p.spots.length === 1 ? 'a door' : `${p.spots.length} doors`}${p.power ? ' <span class="muted">(needs the power on)</span>' : ''}${show}`
    : p.kind === 'trunk' ? `Opens ${p.spots.length === 1 ? 'a locked trunk, cabin or safe' : `${p.spots.length} locked trunks, cabins or safes`}${p.ask ? ' <span class="cc-note" title="Only tarkov.dev\'s map data says so">(?)</span>' : ''}${show}`
      : p.kind === 'entry' ? `Gets you into the map${p.others.length ? `<small class="muted">Or: ${esc(p.others.join(', '))}</small>` : ''}`
        : p.kind === 'puzzle' ? esc(p.text)
          : `${who} <b>${esc(p.extract)}</b>: ${p.pay ? `hand over ${p.count.toLocaleString('en-US')}` : `${p.ask ? 'players report: ' : ''}${esc(p.text)}`}${p.ask ? ' <span class="cc-note">(?)</span>' : ''}`;
  return usesRow(usesTag(p.map, 'now'), body, { kind: 'place' });
}

function usesSell(d) {
  const s = d.sale, slots = d.item.w * d.item.h, who = w => (w === 'flea' ? 'the flea' : w);
  if (s.sellTo === 'keep') return '';
  if (s.sellTo === 'none') return 'Nobody buys it now.';
  return `${s.sellTo === 'flea' ? 'The flea' : esc([s.trader, ...(s.also || [])].join(' or '))} pays the most: <b>${rub(s.each)}</b>${slots > 1 ? ` (${rub(s.each / slots)} a slot)` : ''}.${s.later ? ` ${esc(who(s.later.who)).replace(/^t/, 'T')} pays ${rub(s.later.each)} ${s.later.level ? `from level ${s.later.level}` : 'once unlocked'}.` : ''}`;
}

// What he still needs, in the numbers of the Needed items tab.
function usesNeed(d) {
  const w = d.want, parts = [], n = x => x.toLocaleString('en-US'), fir = w.fir && (w.fir === w.quest ? ', found in raid,' : ` (${n(w.fir)} found in raid)`);
  if (w.quest) parts.push([w.quest, `${fir || ''} for ${usesN(w.quests, 'quest')}`]);
  if (w.hideout) parts.push([w.hideout, ' for the hideout']);
  if (!parts.length) return ''; // wanted among others only: the counters name those quests
  const all = parts.map(([x, why]) => `${n(x)}${why}`).join(' and ');
  return w.have ? (w.left ? `You still need <b>${n(w.left)}</b>: ${all}, less the ${n(w.have)} you have.` : `You have <b>enough</b>: ${all}.`)
    : parts.length === 1 ? `You still need <b>${n(w.left)}</b>${parts[0][1]}.` : `You still need <b>${n(w.left)}</b>: ${all}.`;
}

// The count of this item, the one on Needed items. Money has none there. An item that's only wanted among others
// ("any of these") has no row of its own there either: the quest's own count, shared by all of them, stands in for it.
const usesOwnCount = w => !w.money && (w.have > 0 || w.quest + w.hideout > 0 || !w.shared.length);
const usesShared = s => `${s.have >= s.total ? 'enough' : `need ${(s.total - s.have).toLocaleString('en-US')}`} of ${s.total.toLocaleString('en-US')}`;
const usesCounter = d => {
  const w = d.want;
  return usesOwnCount(w) ? `<div class="uses-have"><span>You have</span>${Counts.box(d.item.id, w.have)}<small class="muted" data-unlisted>${usesUnlisted(w)}</small></div>` : '';
};
const usesSharedCounters = d => d.want.shared.map(s => `
    <div class="uses-have"><span>Set aside for <b>${esc(s.task)}</b> ${s.of > 1 || s.fir ? `<small class="muted">(${[s.of > 1 && `any of ${s.of} items`, s.fir && 'found in raid'].filter(Boolean).join(', ')})</small>` : ''}</span>${Counts.box(s.id, s.have, `How many you've set aside for ${s.task}`)}<small class="muted" data-shared="${esc(s.id)}">${usesShared(s)}</small></div>`).join('');
const usesUnlisted = w => (w.have && !w.quest && !w.hideout && !w.shared.length ? "Needed items doesn't list it, because no quest or hideout level still wants it." : '');

// New counts, by item id, put into the page's data. True when it's about this item.
function usesTakeCounts(d, have) {
  const w = d.want, mine = d.item.ids.find(id => id in have);
  if (mine) { w.have = have[mine]; w.left = Math.max(0, w.quest + w.hideout - w.have); }
  const shared = w.shared.filter(s => s.id in have);
  for (const s of shared) s.have = have[s.id];
  return !!mine || shared.length > 0;
}
// Only the numbers change on the page, so the button he's clicking and a number he's typing stay as they are.
function usesShowCounts() {
  const d = usesUi.data, w = d.want, box = $('#uses-item'), need = box.querySelector('[data-need]'), none = box.querySelector('[data-unlisted]');
  for (const b of box.querySelectorAll('[data-have]')) { const inp = b.querySelector('input'); if (!inp.dataset.typing) inp.value = b.dataset.have === d.item.id ? w.have : w.shared.find(s => s.id === b.dataset.have)?.have ?? 0; }
  if (need) need.innerHTML = usesNeed(d);
  if (none) none.textContent = usesUnlisted(w);
  for (const s of w.shared) { const t = [...box.querySelectorAll('[data-shared]')].find(x => x.dataset.shared === s.id); if (t) t.textContent = usesShared(s); }
}
function usesSetCount(id, n) {
  const d = usesUi.data;
  if (!d) return;
  const have = Counts.clean(n);
  usesTakeCounts(d, { [id]: have });
  usesShowCounts();
  Counts.save(usesUi.mode, id, have);
}
// A count was changed: here, on Needed items or in another window.
function onUsesCount({ mode, have = {} }) {
  if (mode !== app.mode) return;
  Object.assign(usesUi.told, have);
  if (!usesUi.data || usesUi.mode !== mode) return;
  const now = Object.fromEntries(Object.entries(have).map(([id, n]) => [id, Counts.of(mode, usesUi.data.item.ids.includes(id) ? usesUi.data.item.id : id, n)]));
  if (usesTakeCounts(usesUi.data, now)) usesShowCounts();
}

function usesGet(d) {
  const g = d.get, flea = g.flea, sum = [];
  const buy = g.traders.find(t => t.ok);
  if (buy) sum.push(`${esc(buy.trader)} sells it for ${rub(buy.price)}`); else if (g.traders.length) sum.push(`${esc(g.traders[0].trader)} ${g.traders[0].level} sells it`);
  if (flea?.price) sum.push(`flea ${rub(flea.price)}${flea.level ? ` from level ${flea.level}` : ''}`);
  for (const k of ['craft', 'barter']) { const n = g.trades.filter(t => t.kind === k).length; if (n) sum.push(usesN(n, k)); }
  if (g.quests.length) sum.push(usesN(g.quests.length, 'quest reward'));
  if (g.circle.length) sum.push(usesN(g.circle.length, 'circle recipe'));
  const none = flea?.never ? "Nobody sells it and nothing makes it, and it can't be bought on the flea. It has to be found." : flea?.shut ? "Nobody sells it and nothing makes it, and the season's flea isn't open yet." : 'Nobody sells it right now and nothing makes it.';
  if (!sum.length) return `<p class="uses-get muted">Where to get it: ${none}</p>`;
  const rows = [
    ...g.traders.map(t => usesRow(usesTag(t.ok ? 'You can now' : t.quest ? `After ${t.quest}` : `Needs ${t.trader} ${t.level}`, t.ok ? 'good' : 'later'), `${esc(t.trader)} ${t.level} sells it for ${rub(t.price)}`)),
    ...(flea?.price ? [usesRow(usesTag(flea.level ? `From level ${flea.level}` : 'You can now', flea.level ? 'later' : 'good'), `Flea market, from ${rub(flea.price)}`)] : []),
    ...g.trades.map(t => usesTrade(t).replace('<div class="small">', `<div class="small">${t.kind === 'craft' ? 'Craft' : 'Barter'} at `)),
    ...g.quests.map(q => usesRow(usesTag(q.status === 'done' ? 'Done' : q.status === 'active' ? 'Started' : 'Quest', q.status === 'done' ? 'over' : 'now'), `${usesN(q.count, 'comes', 'come')} with <b>${esc(q.task)}</b> <span class="muted">${esc(q.trader || '')}</span>`, { over: q.status === 'done' })),
    ...g.circle.map(usesCircle)];
  return `<details class="uses-get"><summary>Where to get it: <span class="muted">${sum.join(' · ')}</span></summary>${rows.join('')}</details>`;
}

function renderUses({ keep = false } = {}) {
  const d = usesUi.data, box = $('#uses-item');
  $('#uses-mode').textContent = MODE_LABEL[app.mode] || app.mode;
  if (!d) return;
  const open = keep ? [...box.querySelectorAll('details')].map(x => x.open) : [];
  const back = keep ? Counts.keep(box) : () => {};
  const quests = d.quests.map(q => ({ q, st: usesQuestState(q) })).sort((a, b) => a.st[2] - b.st[2] || b.q.steps.some(s => s.fir) - a.q.steps.some(s => s.fir) || a.q.task.localeCompare(b.q.task));
  const qRows = quests.map(({ q, st }) => usesRow(usesTag(st[0], st[1]), `<div><b>${esc(q.task)}</b> <span class="muted">${esc(q.trader || '')}${q.byHand ? ' · from guides' : ''}${st[4] ? ` · ${esc(st[4])}` : ''}</span></div>${[...new Set(q.steps.map(usesStep))].map(s => `<div class="uses-step">${s}</div>`).join('')}`, { over: st[1] === 'over', kind: 'quest' }));
  const maybe = d.maybe.length ? `<p class="muted small">${d.maybe.map(m => `It may also count for ${esc(m.task)}, which takes ${esc(m.text.replace(/^./, c => c.toLowerCase()))}`).join('. ')}. The app can't tell which items that covers.</p>` : '';
  const hRows = d.hideout.map(h => usesRow(usesTag(h.built ? 'Built' : h.next ? 'Next level' : 'Not built', h.built ? 'over' : h.next ? 'good' : 'now'), `<b>${esc(h.station)} ${h.level}</b>: ${h.count.toLocaleString('en-US')}`, { over: h.built, kind: 'hideout' }));
  const jobs = d.jobs.map(j => usesRow(usesTag(j.built === false ? `Needs ${j.station}` : j.station || 'Any time', j.built === false ? 'later' : 'now'), `${esc(j.text)}${j.guide ? ' <span class="muted">(from player guides)</span>' : ''}`, { kind: 'job' }));
  const places = d.places.map(usesPlace);
  const list = l => `${l.slice(0, 14).map(esc).join(', ')}${l.length > 14 ? `<details><summary>and ${l.length - 14} more</summary>${l.slice(14).map(esc).join(', ')}</details>` : ''}`;
  const guns = d.guns ? [usesRow(usesTag(usesN(d.guns.guns.length, 'gun'), 'now'), d.guns.ammo ? `${esc(d.guns.ammo)}, shot by: ${list(d.guns.guns)}` : `Fits ${d.guns.straight.length === d.guns.guns.length ? '' : d.guns.straight.length ? 'these, some only through another part: ' : 'these through another part: '}${list(d.guns.guns)}`, { kind: 'gun' })] : [];
  const secs = [['Quests', qRows, 'quests'], ['Hideout levels', hRows, 'the hideout'], ['Crafts', d.crafts.map(usesTrade), 'crafts'], ['Barters', d.barters.map(usesTrade), 'barters'], ['Cultist circle recipes', d.circle.map(usesCircle), 'fixed cultist circle recipes'],
    ['Doors, extracts and maps', places, 'doors', 'extracts'], ['Other uses', jobs, ''], [d.guns?.ammo ? 'Guns that shoot it' : 'Guns it fits', guns, '']];
  const lists = d.quests.length + d.hideout.length + d.crafts.length + d.barters.length + d.circle.length + d.places.length + d.jobs.length;
  const now = quests.some(x => x.st[3]) || d.hideout.some(h => !h.built) || [...d.crafts, ...d.barters].some(t => t.available) || d.circle.some(r => !r.done) || d.places.length || d.jobs.some(j => j.built !== false);
  const over = !now && ![...d.crafts, ...d.barters].length && quests.every(x => x.st[1] === 'over') && d.hideout.every(h => h.built) && !d.jobs.length;
  const gaps = d.missing.length ? `tarkov.dev didn't send ${usesAnd(d.missing)}, so that part is missing here.` : '';
  const notes = [
    !lists ? `<b>${guns.length ? "It's only for guns." : 'No list has a use for it.'}</b> No quest, hideout level, craft, barter, fixed circle recipe, door or extract takes ${esc(d.item.name)} on your ${esc(MODE_LABEL[d.mode] || d.mode)} character. The lists are tarkov.dev's, and a guide can still show a use that a game update has taken out.`
      : over ? "<b>You're done with it.</b> Every quest that wants it is over and every level is built."
        : !now ? "<b>Nothing takes it yet.</b> Everything below needs something first, and says what." : '',
    d.item.allergic ? "<b>You're allergic to it.</b> Don't use it on this character." : '',
    gaps,
    d.hideout.length && !d.hideoutSet ? 'You have no hideout levels set yet, so every level counts as not built. Set them on the Hideout tab.' : '',
  ].filter(Boolean);
  const not = lists ? secs.filter(([, rows, word]) => word && !rows.length).flatMap(x => x.slice(2)) : [];
  box.innerHTML = `<div class="uses-head">${usesPicture(d.item, 'big')}<div>
      <h2>${esc(d.item.name)}</h2>
      <div class="muted small">${[d.item.type, d.item.shortName && d.item.shortName !== d.item.name ? `in your stash: ${d.item.shortName}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
      ${usesCounter(d)}${usesNeed(d) ? `<p data-need>${usesNeed(d)}</p>` : ''}${usesSharedCounters(d)}${usesSell(d) ? `<p>${usesSell(d)}</p>` : ''}</div></div>
    ${notes.map(n => `<div class="uses-note">${n}</div>`).join('')}
    <div class="uses-cols">${secs.map(([title, rows], i) => usesSection(title, rows, { note: i ? '' : maybe })).join('')}</div>
    ${maybe && !qRows.length ? maybe : ''}
    ${not.length || d.broad.length ? `<p class="muted small">${not.length ? `Not used in ${esc(not.length < 2 ? not[0] : `${not.slice(0, -1).join(', ')} or ${not[not.length - 1]}`)}.` : ''}${d.broad.length ? ` ${esc(usesAnd(d.broad))} ${d.broad.length === 1 ? 'takes' : 'take'} nearly any item, this one too.` : ''}</p>` : ''}
    ${usesGet(d)}`;
  box.querySelectorAll('details').forEach((x, i) => { if (open[i]) x.open = true; });
  back();
  if (!keep) $('#tab-uses').scrollTop = 0;
}

// A key's door on its map, with the locked doors shown.
async function usesShowDoor(p) {
  if (!p?.spots?.length) return;
  const box = $('#layer-doors');
  showTab('map');
  if (viewOf(p.mapKey) !== app.viewMap) await showMap(p.mapKey);
  if (!box.checked) { box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true })); }
  mapView.followPending = { ...p.spots[0], map: p.mapKey };
  followMyFloor();
  wakeMap(map => map.setView(pos(p.spots[0]), zoomOnMe(map, metaFor(app.viewMap), 8), { animate: false }));
}

// ---- kept up to date
function onUsesChanged(modeChanged) {
  usesUi.stale = true;
  if (modeChanged) { usesUi.found = null; usesUi.data = null; }
  if (!usesShowing()) return;
  clearTimeout(usesUi.timer);
  usesUi.timer = setTimeout(loadUses, 300);
}
// The quest list came in, or a newer one: what stands at each quest is worked out from it.
function onUsesQuests() { if (usesUi.data && usesUi.mode === app.mode) renderUses({ keep: true }); }
function loadUses() {
  $('#uses-mode').textContent = MODE_LABEL[app.mode] || app.mode;
  const id = usesUi.id || localStorage.getItem('tf-uses');
  if (id) { usesUi.id = id; openUses(id, { quiet: true }); }
  if ($('#uses-search').value.trim().length >= 2) findUses();
}

$('#uses-search').addEventListener('input', () => { clearTimeout(usesUi.findTimer); usesUi.findTimer = setTimeout(findUses, 180); });
$('#tab-uses').addEventListener('click', e => {
  const map = e.target.closest('[data-place]');
  if (map) { usesShowDoor(usesUi.data.places[Number(map.dataset.place)]).catch(err => toast(`Couldn't show it: ${err.message}`, 'warn')); return; }
  const step = e.target.closest('[data-have] button[data-step]');
  if (step) { const inp = step.parentElement.querySelector('input'); delete inp.dataset.typing; usesSetCount(step.parentElement.dataset.have, Number(inp.value) + Number(step.dataset.step)); return; }
  const b = e.target.closest('[data-uses]');
  if (b) openUses(b.dataset.uses);
});
$('#uses-item').addEventListener('input', e => { if (e.target.closest('[data-have]')) e.target.dataset.typing = '1'; });
$('#uses-item').addEventListener('change', e => { const box = e.target.closest('[data-have]'); if (box && !Counts.drawing) { delete e.target.dataset.typing; usesSetCount(box.dataset.have, e.target.value); } });
// No big picture there: the small one, once.
$('#tab-uses').addEventListener('error', e => { const i = e.target; if (i.dataset?.small && i.getAttribute('src') !== i.dataset.small) { i.closest('.cc-tile')?.classList.add('small-pic'); i.src = i.dataset.small; } }, true);
document.querySelector('.tabs button[data-tab="uses"]').addEventListener('click', loadUses); // prices move
if (usesShowing()) loadUses();
