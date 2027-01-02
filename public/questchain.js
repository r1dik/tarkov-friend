'use strict';
// Quest chain view (the user, Dec 18): pick a trader and see their quests step by step, what each one
// needs (earlier quests, level, trader level or reputation), what it gives, and what it leads to,
// with his done and active quests on the character shown.

const CHAIN_MONEY = { '5449016a4bdc2d6f028b456f': n => rub(n), '5696686a4bdc2da3298b456a': n => `$${n.toLocaleString('en-US')}`, '569668774bdc2da2298b4568': n => `€${n.toLocaleString('en-US')}` };

function chainIndex() {
  if (chainIndex.cache?.tasks === app.tasks) return chainIndex.cache;
  const byId = new Map(app.tasks.map(t => [t.id, t]));
  const leadsTo = new Map();
  for (const t of app.tasks) for (const r of t.taskRequirements || []) {
    const id = r.task?.id;
    if (!byId.has(id)) continue;
    if (!leadsTo.has(id)) leadsTo.set(id, []);
    leadsTo.get(id).push(t);
  }
  // Step = the longest line of earlier quests before it, across every trader.
  const depth = new Map();
  const visit = (t, seen) => {
    if (depth.has(t.id)) return depth.get(t.id);
    if (seen.has(t.id)) return 0;
    seen.add(t.id);
    let d = 0;
    for (const r of t.taskRequirements || []) { const p = byId.get(r.task?.id); if (p) d = Math.max(d, visit(p, seen) + 1); }
    depth.set(t.id, d);
    return d;
  };
  for (const t of app.tasks) visit(t, new Set());
  chainIndex.cache = { tasks: app.tasks, byId, leadsTo, depth };
  return chainIndex.cache;
}

function chainNeedText(r, byId) {
  const p = byId.get(r.task?.id);
  if (!p) return null;
  const want = (r.status || []).map(s => String(s).toLowerCase());
  const failed = want.includes('failed');
  const how = want.includes('active') ? (failed ? 'started or failed' : 'started')
    : want.includes('complete') || !want.length ? (failed ? 'done or failed' : 'done') : failed ? 'failed' : want.join('/');
  return { p, how, met: needMet(r) };
}

function chainRewards(t) {
  const r = t.rewards || {};
  const out = [];
  if (t.experience) out.push(`${t.experience.toLocaleString('en-US')} XP`);
  for (const i of r.items || []) out.push(CHAIN_MONEY[i.id] ? CHAIN_MONEY[i.id](i.count) : `${i.count > 1 ? `${i.count} x ` : ''}${i.name}`);
  for (const s of r.standing || []) out.push(`${s.standing > 0 ? '+' : ''}${s.standing} ${s.trader}`);
  for (const k of r.skills || []) out.push(`${k.name} skill level ${k.level}`);
  for (const n of r.traders || []) out.push(`unlocks ${n}`);
  for (const o of r.offers || []) out.push(`${o.trader} sells ${o.item.shortName || o.item.name}${o.level ? ` at LL${o.level}` : ''}`);
  for (const c of r.crafts || []) out.push(`craft ${c.item.shortName || c.item.name} at ${c.station}${c.level ? ` ${c.level}` : ''}`);
  return out;
}

function chainCard(t, ix, trader, seen) {
  const st = taskStatus(t.id);
  const state = st || (isAvailable(t, seen) ? 'available' : t.hiddenUnlock && couldTake(t, seen) ? 'hidden' : 'locked');
  const link = q => `<a href="#" data-chain-go="${esc(q.id)}">${esc(q.name)}</a>${q.trader?.id !== trader ? ` <span class="muted">(${esc(q.trader?.name)})</span>` : ''}`;
  const needs = [];
  if ((t.minPlayerLevel || 0) > 1) needs.push(`<li class="${(profile().playerLevel || 1) >= t.minPlayerLevel ? 'met' : ''}">level ${t.minPlayerLevel}</li>`);
  for (const r of t.taskRequirements || []) {
    const n = chainNeedText(r, ix.byId);
    if (n) needs.push(`<li class="${n.met ? 'met' : ''}">${link(n.p)}${n.how === 'done' ? '' : ` ${esc(n.how)}`}</li>`);
  }
  for (const r of t.traderRequirements || []) needs.push(`<li>${esc(r.trader)} ${r.type === 'level' ? `level ${esc(r.value)}` : `${esc(r.type)} ${esc(r.compare)} ${esc(r.value)}`}</li>`);
  if (t.hiddenUnlock) needs.push(`<li${st ? ' class="met"' : ''}>${esc(unlockText(t))}</li>`);
  const rewards = chainRewards(t);
  const next = (ix.leadsTo.get(t.id) || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="quest chain-card ${esc(state)}" data-id="${esc(t.id)}">
    <h4><a href="${esc(t.wikiLink || '#')}" target="_blank" rel="noopener">${esc(t.name)}</a>${t.kappaRequired ? '<span class="tag kappa">Kappa</span>' : ''}${t.lightkeeperRequired ? '<span class="tag">LK</span>' : ''}${byHandTag(t)}</h4>
    <div class="meta"><b class="chain-state">${esc({ done: 'Done', active: 'Active', failed: 'Failed', available: 'Available', locked: 'Not yet', hidden: 'Maybe' }[state])}</b>${questMap(t.map)?.name ? ` · ${esc(questMap(t.map).name)}` : ''}</div>
    ${needs.length ? `<div class="chain-sec">Needs<ul>${needs.join('')}</ul></div>` : '<div class="chain-sec muted">Needs nothing before it</div>'}
    ${rewards.length ? `<div class="chain-sec">Rewards<ul>${rewards.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${next.length ? `<div class="chain-sec">Leads to<ul>${next.map(q => `<li>${link(q)}</li>`).join('')}</ul></div>` : ''}
    <div class="actions">
      <button data-set="active" class="${st === 'active' ? 'on' : ''}">Active</button>
      <button data-set="done" class="${st === 'done' ? 'on' : ''}">Done</button>
      ${st ? '<button data-set="none">Clear</button>' : ''}
    </div>
  </div>`;
}

let chainPicked = false;
$('#quest-trader').addEventListener('change', () => { chainPicked = false; });
function renderQuestChain() {
  const sel = $('#quest-trader');
  let trader = sel.value;
  if (!trader) {
    chainPicked = true; // the view picked a trader, not him: put back when he leaves it
    const first = [...sel.options].find(o => o.value && /prapor/i.test(o.textContent)) || [...sel.options].find(o => o.value);
    if (first) { trader = first.value; sel.value = trader; }
  }
  const ix = chainIndex();
  const seen = loyaltySeen();
  const mine = app.tasks.filter(t => t.trader?.id === trader && (!$('#quest-kappa').checked || t.kappaRequired));
  const steps = [...new Set(mine.map(t => ix.depth.get(t.id) || 0))].sort((a, b) => a - b);
  const done = mine.filter(t => taskStatus(t.id) === 'done').length;
  $('#quest-count').textContent = `${mine.length} quest${mine.length === 1 ? '' : 's'}, ${done} done`;
  const sortIn = (a, b) => (a.minPlayerLevel || 0) - (b.minPlayerLevel || 0) || a.name.localeCompare(b.name);
  $('#quest-list').innerHTML = mine.length
    ? `<div class="chain">${steps.map((d, i) => `<div class="chain-step"><h3>Step ${i + 1}</h3>${mine.filter(t => (ix.depth.get(t.id) || 0) === d).sort(sortIn).map(t => chainCard(t, ix, trader, seen)).join('')}</div>`).join('')}</div>`
    : '<p class="muted">Pick a trader to see their quest chain.</p>';
}

function chainGo(id) {
  const t = chainIndex().byId.get(id);
  if (!t) return;
  if ($('#quest-trader').value !== t.trader?.id) { $('#quest-trader').value = t.trader?.id || ''; renderQuestChain(); }
  const card = document.querySelector(`#quest-list .chain-card[data-id="${CSS.escape(id)}"]`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  card.classList.add('flash');
  setTimeout(() => card.classList.remove('flash'), 1600);
}

$('#quest-list').addEventListener('click', e => {
  const go = e.target.closest('[data-chain-go]');
  if (!go) return;
  e.preventDefault();
  chainGo(go.dataset.chainGo);
});

$('#quest-view').addEventListener('change', () => {
  const chain = $('#quest-view').value === 'chain';
  $('#tab-quests').classList.toggle('chain-view', chain);
  if (!chain && chainPicked) $('#quest-trader').value = '';
  chainPicked = false;
  renderQuests();
});
