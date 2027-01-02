'use strict';
// Raid planner tab: which map moves the most of your open quests along, and what to bring there.
// The user, Dec 27 2026: "add all 3" (raid planner, document counter, allergy warning).

// Steps that happen in the stash or at a trader, so no map helps with them.
const PLAN_AT_HOME = new Set(['giveItem', 'giveQuestItem', 'buildWeapon', 'traderLevel', 'skill', 'sellItem', 'taskStatus', 'traderStanding', 'globalVariable', 'dialogue']);
// One item to look for, on whichever map it turns up: the Needed items tab lists these.
const PLAN_LOOT = new Set(['findItem']);

// tasks: the quest list; status(id): 'active' | 'done' | 'failed' | null; couldTake(t): counts as one to pick up;
// mapOf(m): { key, name } of the map a raid is really played on; maps: [{ key, name, accessKeys }], one per playable map.
// Returns { maps, anywhere, atHome, open }: maps that help first, each with its quests and what to bring.
function planRaids({ tasks, status, couldTake = () => false, mapOf, maps }) {
  const keyNames = new Map();
  for (const t of tasks) for (const n of t.neededKeys || []) for (const k of n.keys || []) if (k?.id) keyNames.set(k.id, k.name || k.id);
  const plans = new Map(maps.map(m => [m.key, { key: m.key, name: m.name, access: m.accessKeys || [], quests: [], keys: new Map(), items: new Map(), gear: [] }]));
  const anywhere = [], atHome = [];
  let open = 0;
  for (const t of planOnePerPair(tasks, status)) {
    const active = status(t.id) === 'active';
    if (!active && !couldTake(t)) continue;
    if (active) open++;
    const spots = []; // [{ o, on: Set of map keys, or null for any map }]
    for (const o of t.objectives || []) {
      if (PLAN_AT_HOME.has(o.type) || PLAN_LOOT.has(o.type)) continue;
      const named = (o.maps?.length ? o.maps : [...(o.zones || []).map(z => z.map), ...(o.possibleLocations || []).map(l => l.map)]).filter(Boolean);
      let on = new Set(named.map(m => mapOf(m)?.key).filter(k => plans.has(k)));
      // tarkov.dev lists End of the Line for "Locate the secret exfil on Customs": the map the step names wins.
      const said = [...on].filter(k => String(o.description || '').includes(plans.get(k).name));
      if (said.length && on.size > 1) on = new Set(said);
      // "On any location excluding Factory" names nearly every map: that's no reason to pick one of them.
      spots.push({ o, on: on.size && on.size <= maps.length / 2 ? on : null, not: on.size > maps.length / 2 ? maps.filter(m => !on.has(m.key)).map(m => m.name) : [] });
    }
    const must = spots.filter(s => !s.o.optional);
    if (!must.length) { atHome.push({ task: t, active }); continue; }
    const here = new Set(must.flatMap(s => (s.on ? [...s.on] : [])));
    const loose = must.filter(s => !s.on);
    if (!here.size) { anywhere.push({ task: t, active, steps: loose.map(s => s.o), not: [...new Set(loose.flatMap(s => s.not))] }); continue; }
    for (const key of here) {
      const p = plans.get(key);
      const mine = spots.filter(s => s.on?.has(key));
      const steps = mine.filter(s => !s.o.optional);
      p.quests.push({ task: t, active, steps: steps.map(s => s.o), optional: mine.filter(s => s.o.optional).map(s => s.o), whole: must.every(s => !s.on || s.on.has(key)), elsewhere: [...new Set(must.filter(s => s.on && !s.on.has(key)).flatMap(s => [...s.on]))].map(k => plans.get(k).name) });
      planBring(p, t, mine.map(s => s.o), (t.neededKeys || []).filter(n => !n.map || mapOf(n.map)?.key === key), keyNames);
    }
  }
  const out = [...plans.values()].filter(p => p.quests.length).map(p => {
    p.quests.sort((a, b) => b.active - a.active || b.whole - a.whole || b.steps.length - a.steps.length || a.task.name.localeCompare(b.task.name));
    const steps = p.quests.reduce((n, q) => n + q.steps.length, 0);
    const list = m => [...m.values()].map(x => ({ ...x, quests: [...x.quests] })).sort((a, b) => a.name.localeCompare(b.name));
    return { ...p, keys: list(p.keys), items: list(p.items), steps, open: p.quests.filter(q => q.active).length, whole: p.quests.filter(q => q.whole).length };
  }).sort((a, b) => b.quests.length - a.quests.length || b.open - a.open || b.whole - a.whole || b.steps - a.steps || a.name.localeCompare(b.name));
  return { maps: out, anywhere, atHome, open };
}

// A quest that exists once for BEAR and once for USEC under one name counts once: the one you have, else the first.
function planOnePerPair(tasks, status) {
  const pairs = new Map();
  for (const t of tasks) if (t.factionName && t.factionName !== 'Any') (pairs.get(t.name) || pairs.set(t.name, []).get(t.name)).push(t);
  const skip = new Set();
  for (const l of pairs.values()) {
    if (l.length < 2) continue;
    const keep = l.find(t => status(t.id) === 'active') || (l.some(t => status(t.id)) ? null : l[0]);
    for (const t of l) if (t !== keep) skip.add(t.id);
  }
  return tasks.filter(t => !skip.has(t.id));
}

// Adds what one quest's steps on a map need: keys, things to plant or fire, and gear for kills.
function planBring(p, t, steps, needed, keyNames) {
  const add = (map, refs, extra, n = 1) => {
    const ids = refs.map(r => r.id).sort();
    const id = ids.join('|') + (extra.fir ? ':fir' : '') + (extra.quest ? ':quest' : '');
    const row = map.get(id) || map.set(id, { ids, name: planNames(refs), names: refs.map(r => r.name), count: 0, quests: new Set(), ...extra }).get(id);
    row.count += n;
    row.quests.add(t.name);
  };
  const seen = new Set();
  for (const o of steps) {
    // requiredKeys: a list of doors, each with the keys that open it.
    for (const door of o.requiredKeys || []) {
      const ids = [...new Set([door].flat(2).map(k => (typeof k === 'string' ? k : k?.id)).filter(Boolean))];
      const sig = ids.slice().sort().join('|');
      if (!ids.length || seen.has(sig)) continue;
      seen.add(sig); ids.forEach(i => seen.add(i));
      add(p.keys, ids.map(id => ({ id, name: keyNames.get(id) || 'A key' })), {});
    }
    const n = Number(o.count) || 1;
    if (o.type === 'mark' && o.markerItem) add(p.items, [o.markerItem], {}, n);
    else if (o.type === 'plantItem' && o.items?.length) add(p.items, o.items, o.foundInRaid ? { fir: true } : {}, n);
    else if (o.type === 'plantItem' && o.itemsText) add(p.items, [{ id: `text:${o.itemsText}`, name: o.itemsText }], o.foundInRaid ? { fir: true } : {}, n);
    else if (o.type === 'plantQuestItem' && o.questItem) add(p.items, [o.questItem], { quest: true }, n);
    else if (o.type === 'useItem' && o.useAny?.length) add(p.items, o.useAny, {}, n);
    if (o.weapons || o.weaponParts || o.wear || o.avoid) p.gear.push({ step: o, quest: t.name });
  }
  // Keys the quest lists for this map that no single step names.
  for (const k of needed.flatMap(n => n.keys || [])) if (k?.id && !seen.has(k.id)) { seen.add(k.id); add(p.keys, [k], {}); }
}

const planNames = refs => { const n = [...new Set(refs.map(r => r.name))]; return n.length <= 3 ? n.join(' or ') : `${n.slice(0, 2).join(', ')} or ${n.length - 2} others that fit`; };

if (typeof module !== 'undefined' && module.exports) module.exports = { planRaids };

// ---------------------------------------------------------------- the tab
const planUi = { pick: null, plan: null, stale: true };
const planShowing = () => $('#tab-planner').classList.contains('active');
const planCount = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Ground Zero 21+ is the same map with the same quests: which of the two you get goes by your level.
const planKey = n => (n === 'ground-zero-21' ? 'ground-zero' : questMapKey(n));
const planMapToShow = key => (key === 'ground-zero' && (profile().playerLevel || 1) > 20 && apiMapFor('ground-zero-21') ? 'ground-zero-21' : key);

function makePlan() {
  const maps = app.maps.filter(m => planKey(m.normalizedName) === m.normalizedName).map(m => ({ key: m.normalizedName, name: m.name, accessKeys: m.accessKeys || [] }));
  const seen = loyaltySeen(), also = $('#plan-could').checked;
  return planRaids({ tasks: app.tasks, status: taskStatus, couldTake: t => also && isAvailable(t, seen), mapOf: m => ({ key: planKey(m.normalizedName) }), maps });
}

function renderPlanner() {
  planUi.stale = false;
  const plan = planUi.plan = makePlan();
  $('#plan-mode').textContent = MODE_LABEL[app.mode] || app.mode;
  if (!plan.maps.some(m => m.key === planUi.pick)) planUi.pick = plan.maps[0]?.key || null;
  const most = plan.maps[0]?.quests.length || 1;
  $('#plan-maps').innerHTML = plan.maps.map((m, i) => `<button type="button" class="plan-map${m.key === planUi.pick ? ' on' : ''}" data-map="${esc(m.key)}" aria-pressed="${m.key === planUi.pick}">
      <span class="plan-rank">${i + 1}</span><span class="plan-main"><b>${esc(m.name)}</b><span class="plan-bar"><i style="width:${Math.round(100 * m.quests.length / most)}%"></i></span>
      <small>${m.whole ? `${m.whole === m.quests.length ? (m.whole === 1 ? 'needs' : 'all need') : `${m.whole} need${m.whole === 1 ? 's' : ''}`} no other map · ` : ''}${planCount(m.steps, 'step')}</small></span>
      <span class="plan-n"><b>${m.quests.length}</b><small>${m.quests.length === 1 ? 'quest' : 'quests'}</small></span></button>`).join('')
    || `<p class="muted">${plan.open ? 'None of your open quests need one particular map.' : 'No open quests yet. Quests you take in the game are picked up from its log, or bring them in on the Quests tab.'}</p>`;
  const notes = [];
  if (plan.atHome.length) notes.push(`${planCount(plan.atHome.length, 'quest')} only need${plan.atHome.length === 1 ? 's' : ''} items or work outside a raid (see Needed items).`);
  if (app.tasks.some(t => t.byHand)) notes.push("Season 2's new quests count once you mark them Active on the Quests tab: the app can't pick them up from the game's log yet.");
  notes.push("The game doesn't log single steps, so a step you've already done still counts until the quest is finished.");
  $('#plan-notes').innerHTML = notes.map(n => `<p class="muted small">${esc(n)}</p>`).join('');
  $('#plan-anywhere').innerHTML = plan.anywhere.length ? `<h3>On any map</h3>${plan.anywhere.map(q => planQuest(q)).join('')}` : '';
  renderPlanMap();
}

function planQuest(q) {
  const t = q.task;
  return `<div class="plan-quest" style="border-left-color:${colorFor(t.id)}"><b>${esc(t.name)}</b> <span class="muted">${esc(t.trader?.name)}</span>${q.active ? '' : ' <span class="tag">could take</span>'}
    <ul>${q.steps.map(o => `<li>${esc(objectiveText(o))}</li>`).join('')}${(q.optional || []).map(o => `<li class="optional">${esc(objectiveText(o))} (optional)</li>`).join('')}</ul>
    ${q.elsewhere?.length ? `<small class="muted">Also needs ${esc(q.elsewhere.join(', '))}</small>` : ''}${q.not?.length && q.not.length <= 6 ? `<small class="muted">Not on ${esc(q.not.join(', '))}</small>` : ''}</div>`;
}

const planPic = id => (String(id).startsWith('text:') ? '<span class="plan-nopic"></span>' : `<img src="https://assets.tarkov.dev/${encodeURIComponent(id)}-icon.webp" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`);
const planRow = (r, note = '') => `<div class="plan-item">${planPic(r.ids[0])}<div><b>${r.count > 1 ? `${r.count} × ` : ''}${esc(r.name)}</b>${r.fir ? ' <span class="fir">FIR</span>' : ''}${note}<small class="muted">${esc(r.quests.join(', '))}</small></div></div>`;

function renderPlanMap() {
  const m = planUi.plan?.maps.find(x => x.key === planUi.pick);
  $('#plan-detail').hidden = !m;
  if (!m) return;
  const bring = [];
  if (m.access.length) bring.push(`<h4>To get in</h4><div class="plan-item">${planPic(m.access[0].id)}<div><b>${esc(m.access.map(k => k.name).join(' or '))}</b></div></div>`);
  if (m.keys.length) bring.push(`<h4>Keys</h4>${m.keys.map(k => planRow({ ...k, count: 1 })).join('')}`);
  if (m.items.length) bring.push(`<h4>Items</h4>${m.items.map(i => planRow(i, i.quest ? ' <span class="tag">quest item, once you have it</span>' : '')).join('')}`);
  const some = g => (g && g.count <= 4 ? g.names.join(', ') : '');
  if (m.gear.length) bring.push(`<h4>For the kills</h4>${m.gear.map(g => { const names = [some(g.step.weapons), some(g.step.weaponParts), some(g.step.wear)].filter(Boolean).join('; '); return `<div class="plan-gear">${esc(objectiveText(g.step))}<small class="muted">${esc(g.quest)}${names ? ` · ${esc(names)}` : ''}</small></div>`; }).join('')}`);
  $('#plan-detail').innerHTML = `<div class="plan-head"><h3>${esc(m.name)}</h3><button type="button" class="primary" data-show-map="${esc(m.key)}">Show on the map</button></div>
    <div class="plan-cols"><section><h3>Bring</h3>${bring.join('') || '<p class="muted">Nothing special for these quests.</p>'}</section>
    <section><h3>Quests there</h3>${m.quests.map(planQuest).join('')}</section></div>`;
}

// Quests, the character or tarkov.dev's data changed.
function onPlanChanged() {
  planUi.stale = true;
  if (planShowing() && app.tasks.length) renderPlanner();
}

if (typeof document !== 'undefined') {
  $('#plan-could').checked = localStorage.getItem('tf-plan-could') === '1';
  $('#plan-could').addEventListener('change', e => { localStorage.setItem('tf-plan-could', e.target.checked ? '1' : '0'); renderPlanner(); });
  $('#plan-maps').addEventListener('click', e => {
    const b = e.target.closest('[data-map]');
    if (!b) return;
    planUi.pick = b.dataset.map;
    document.querySelectorAll('.plan-map').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    renderPlanMap();
    if (matchMedia('(max-width: 900px)').matches) $('#plan-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#plan-detail').addEventListener('click', e => {
    const b = e.target.closest('[data-show-map]');
    if (b) { showTab('map'); showMap(planMapToShow(b.dataset.showMap)); }
  });
  document.querySelector('.tabs button[data-tab="planner"]').addEventListener('click', () => { if (app.tasks.length && planUi.stale) renderPlanner(); });
}
