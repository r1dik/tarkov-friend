'use strict';
// Gunsmith tab. The user, Dec 27: a gun builder with every attachment, a switch for only what his traders sell, the
// Gunsmith quests in a drop-down with a build that passes and what else could go there, and where to get each part.
const gsUi = { data: null, db: null, mode: null, stale: true, worker: null, seq: 0, timer: null, choice: null, kit: '', build: null, kitNow: null, result: null, busy: false,
  open: null, others: new Map(), othersDone: false, filter: '', price: null, saved: null, picked: false, swapped: false, quest: null };

const gsShowing = () => $('#tab-gunsmith').classList.contains('active');
const gsSwitches = () => ({ now: $('#gs-now').checked, flea: $('#gs-flea').checked, barter: $('#gs-barter').checked });
const gsItem = n => gsUi.db.items[n];
const gsNum = (v, d = 1) => String(Number(v.toFixed(d)));
const gsSigned = (v, unit = '') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${gsNum(Math.abs(v))}${unit}`;

function gsLoadSaved() {
  try { gsUi.saved = JSON.parse(localStorage.getItem('tf-gunsmith')) || {}; } catch { gsUi.saved = {}; }
  gsUi.saved.pins ||= {}; gsUi.saved.guns ||= {};
  for (const k of ['now', 'flea', 'barter']) if (gsUi.saved.sw && k in gsUi.saved.sw) $(`#gs-${k}`).checked = !!gsUi.saved.sw[k];
}
function gsSave() {
  gsUi.saved.sw = gsSwitches();
  gsUi.saved.choice = gsUi.choice;
  if (!gsStep() && gsUi.build) gsUi.saved.guns[gsItem(gsUi.build.n).id] = { kit: gsUi.kitNow, tree: gsPack(gsUi.build) };
  try { localStorage.setItem('tf-gunsmith', JSON.stringify(gsUi.saved)); } catch { /* full: the build just isn't remembered */ }
}
// Builds are kept by part id, so they survive an update of the parts data.
const gsPack = node => [gsItem(node.n).id, Object.entries(node.kids).map(([k, v]) => [gsItem(node.n).slots[k].id, gsPack(v)])];
function gsUnpack(p, at = new Map(gsUi.db.items.map((i, n) => [i.id, n]))) {
  const n = at.get(p?.[0]);
  if (n === undefined) return null;
  const node = { n, kids: {} };
  for (const [slot, kid] of p[1] || []) {
    const k = gsItem(n).slots.findIndex(s => s.id === slot), v = k < 0 ? null : gsUnpack(kid, at);
    if (v && gsUi.db.lists[gsItem(n).slots[k].list].includes(v.n)) node.kids[k] = v;
  }
  return node;
}

const gsStep = () => (gsUi.choice?.quest ? gsUi.data.steps.find(s => s.id === gsUi.choice.quest) : null);
const gsPins = () => { const s = gsStep(); return s ? (gsUi.saved.pins[s.id] || []).map(id => gsUi.db.items.findIndex(i => i.id === id)).filter(n => n >= 0) : []; };
const gsReq = () => (gsStep() ? Gunsmith.questRules(gsUi.db, gsStep()) : null);
const gsKit = () => gsUi.db.kits.find(k => k.id === gsUi.kitNow) || null;
// The gun he starts from, with what it costs under the switches as they stand.
function gsPricedKit() {
  const k = gsKit();
  return k ? GunPrices.kits(gsUi.db, gsUi.data.offers, gsSwitches(), k.gun, gsStep()?.gifts || [], k.id)[0] : null;
}

async function loadGunsmith() {
  const mode = app.mode;
  if (!gsUi.saved) gsLoadSaved();
  try {
    const have = gsUi.db && gsUi.mode === mode ? `&have=${encodeURIComponent(gsUi.data.stamp)}` : '';
    const d = await api(`/api/gunsmith?mode=${encodeURIComponent(mode)}${have}`);
    if (app.mode !== mode) return;
    const keep = !d.db && gsUi.build;
    if (d.db) gsUi.db = d.db;
    gsUi.data = d; gsUi.mode = mode; gsUi.stale = false; gsUi.price = null;
    gsWorker().postMessage({ data: { db: d.db, offers: d.offers } });
    gsPickFirst();
    gsControls();
    if (gsStep() || !keep) gsRebuild(); else gsRender();
  } catch (err) { $('#gs-answer').innerHTML = `<div class="gs-verdict bad"><b>Couldn't load the guns and parts</b><p>${esc(err.message)}</p></div>`; $('#gs-build').innerHTML = ''; $('#gs-side').innerHTML = ''; }
}
function onGunsmithChanged() {
  gsUi.stale = true;
  if (!gsShowing()) return;
  clearTimeout(gsUi.timer);
  gsUi.timer = setTimeout(loadGunsmith, 300);
}

function gsWorker() {
  if (gsUi.worker) return gsUi.worker;
  const w = gsUi.worker = new Worker('gunsmith-worker.js');
  w.onmessage = ({ data: m }) => {
    if (m.find === gsUi.seq && m.find) {
      gsUi.busy = false; gsUi.result = m.result;
      if (m.result.build) { gsUi.build = m.result.build; gsUi.kitNow = m.result.kit; }
      else { gsUi.build = null; gsUi.kitNow = null; }
      gsRender();
    }
    if (m.others === gsUi.seq && m.others) {
      if (m.done) gsUi.othersDone = true; else gsUi.others.set(m.n, m.result);
      if (!gsUi.paint) gsUi.paint = setTimeout(() => { gsUi.paint = null; gsRenderPicker(); }, 80);
    }
  };
  w.onerror = e => { gsUi.busy = false; gsUi.build = null; gsUi.result = { build: null, why: 'error', error: e.message || 'unknown error' }; gsRender(); };
  return w;
}

// The quest he's on opens first; after that, what he had open last.
function gsPickFirst() {
  const d = gsUi.data, ok = c => c && (c.quest ? d.steps.some(s => s.id === c.quest) : gsUi.db.items.some(i => i.gun && i.id === c.gun));
  if (gsUi.picked && ok(gsUi.choice) && gsUi.pickedMode === gsUi.mode) return;
  gsUi.pickedMode = gsUi.mode;
  const mine = d.steps.filter(s => /^Gunsmith/.test(s.name));
  const on = mine.find(s => s.status === 'active');
  gsUi.choice = on ? { quest: on.id } : ok(gsUi.saved.choice) ? gsUi.saved.choice : { quest: (mine.find(s => s.status !== 'done') || mine[0] || d.steps[0])?.id };
  if (!ok(gsUi.choice)) gsUi.choice = { gun: gsUi.db.items[0].id };
  gsUi.kit = '';
}

function gsControls() {
  const d = gsUi.data, items = gsUi.db.items;
  const twice = new Set(d.steps.map(s => s.name).filter((n, i, all) => all.indexOf(n) !== i));
  const short = new Map(items.filter(i => i.gun).map(i => [i.id, i.short]));
  const opt = s => `<option value="${esc(s.id)}">${esc(s.name)}${s.oldPart ? ` (formerly Part ${s.oldPart})` : ''}${twice.has(s.name) || !s.name.includes(short.get(s.gun)) ? `: ${esc(short.get(s.gun) || 'no data yet for this gun')}` : ''}${s.status === 'active' ? ' · active' : s.status === 'done' ? ' · done' : ''}</option>`;
  const gs = d.steps.filter(s => /^Gunsmith/.test(s.name)), rest = d.steps.filter(s => !/^Gunsmith/.test(s.name));
  $('#gs-quest').innerHTML = `<optgroup label="Gunsmith quests">${gs.map(opt).join('')}</optgroup>${rest.length ? `<optgroup label="Other quests that need a modded gun">${rest.map(opt).join('')}</optgroup>` : ''}`;
  if (gsUi.choice.quest) $('#gs-quest').value = gsUi.choice.quest;
  const by = {};
  for (const i of items) if (i.gun) (by[i.caliber || 'Other'] ||= []).push(i);
  $('#gs-gun').innerHTML = Object.entries(by).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([c, list]) => `<optgroup label="${esc(c)}">${list.sort((a, b) => a.short.localeCompare(b.short, 'en', { numeric: true })).map(i => `<option value="${esc(i.id)}">${esc(i.short)}</option>`).join('')}</optgroup>`).join('');
  const forQuest = !!gsUi.choice.quest;
  $('#gs-gun-row').hidden = forQuest; $('#gs-quest-row').hidden = !forQuest;
  for (const [id, on] of [['quest', forQuest], ['gun', !forQuest]]) { $(`#gs-kind-${id}`).classList.toggle('on', on); $(`#gs-kind-${id}`).setAttribute('aria-pressed', on); }
  $('#gs-kind-quest').disabled = !d.steps.length;
  $('#gs-intro').innerHTML = `${forQuest ? 'The cheapest build that passes the quest' : 'Put together any gun'} for your <b>${esc(MODE_LABEL[d.mode] || d.mode)}</b> character.${forQuest ? '' : ' Click a part to swap it.'}`;
  if (gsUi.choice.gun) $('#gs-gun').value = gsUi.choice.gun;
  $('#gs-traders').innerHTML = d.traders.filter(t => t.max > 1).map(t => {
    const lv = d.traderLevels[t.id] || 1;
    return `<label class="trader-lv">${esc(t.name)} <select data-trader="${esc(t.id)}">${Array.from({ length: t.max }, (_, i) => `<option value="${i + 1}"${i + 1 === lv ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>`;
  }).join('');
  $('#gs-flea-note').textContent = d.fleaShut ? "(not open yet this season)" : d.playerLevel < d.fleaLevel ? `(opens at level ${d.fleaLevel}; you're level ${d.playerLevel} in Settings)` : '';
  gsKitControl();
}
function gsKitControl() {
  const gun = gsStep() ? gsReq().gun : gsUi.db.items.findIndex(i => i.id === gsUi.choice.gun);
  const sw = gsSwitches(), gifts = gsStep()?.gifts || [];
  const list = gsUi.db.kits.filter(k => k.gun === gun).map(k => GunPrices.kits(gsUi.db, gsUi.data.offers, sw, gun, gifts, k.id)[0]).sort((a, b) => a.cost - b.cost);
  const label = k => `${k.id === gsItem(gun)?.id ? 'Standard gun' : k.name.replace(gsItem(gun)?.name || '', '').trim() || k.name}: ${k.gift ? 'free with the quest' : k.offer ? `${rub(k.cost)}, ${gsWhere(k.offer)}` : "can't get it yet"}`;
  const shown = list.filter(k => k.game || k.offer);
  $('#gs-kit').innerHTML = `<option value="">Cheapest one I can get</option>${shown.map(k => `<option value="${esc(k.id)}">${esc(label(k))}</option>`).join('')}`;
  if (!shown.some(k => k.id === gsUi.kit)) gsUi.kit = '';
  $('#gs-kit').value = gsUi.kit;
}

// A build for what's picked: searched for a quest, the gun as it comes (or as he left it) otherwise.
function gsRebuild({ fresh = false } = {}) {
  gsUi.open = null; gsUi.result = null; gsUi.price = null; gsUi.swapped = false;
  const step = gsStep(), sw = gsSwitches();
  gsUi.seq++;
  if (step) {
    gsUi.busy = true;
    gsWorker().postMessage({ find: gsUi.seq, step, sw, kit: gsUi.kit || null, gifts: step.gifts, pins: gsPins() });
    clearTimeout(gsUi.wait);
    gsUi.wait = setTimeout(() => { if (!gsUi.busy) return; $('#gs-answer').innerHTML = '<div class="gs-verdict wait"><b>Finding a build that passes...</b></div>'; $('.gs').classList.add('busy'); }, 200);
    gsSave();
    return;
  }
  gsUi.busy = false;
  const gun = gsUi.db.items.findIndex(i => i.id === gsUi.choice.gun), old = !fresh && gsUi.saved.guns[gsUi.choice.gun];
  const was = old && gsUnpack(old.tree);
  if (was && gsUi.db.kits.some(k => k.id === old.kit)) { gsUi.build = was; gsUi.kitNow = old.kit; } else {
    const kit = GunPrices.kits(gsUi.db, gsUi.data.offers, sw, gun, [], gsUi.kit || null)[0];
    gsUi.kitNow = kit?.id || null;
    gsUi.build = Gunsmith.fromParts(gsUi.db, gun, kit?.parts || []).build;
  }
  gsSave(); gsRender();
}

const gsPrice = n => (gsUi.price ||= GunPrices.price(gsUi.db, gsUi.data.offers, gsSwitches()))(n);

// "a, b and c", and a slot's name with its article.
const gsAnd = (list, word = 'and') => (list.length > 1 ? `${list.slice(0, -1).join(', ')} ${word} ${list.at(-1)}` : list[0] || '');
const gsDot = text => (/\.$/.test(text) ? text : `${text}.`); // some short names end in a dot of their own
const gsKitName = k => k.name.replace(/ Default$/, '');
const gsA = name => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;

// Where an offer is and what it takes: "Skier LL2", "Flea market", "Mechanic LL1 barter: 1× HDD", "Lavatory level 2 craft: 1× HDD".
const gsWants = (o, full = false) => o.wants.map(w => `${w.count}× ${full && o.wants.length < 3 ? w.name : w.short}`).join(', ');
const gsSwap = o => o.kind === 'barter' || o.kind === 'craft';
const gsWhere = o => (o.kind === 'flea' ? 'Flea market' : o.kind === 'craft' ? `${o.where} level ${o.level} craft` : `${o.where}\u00a0LL${o.level}${o.kind === 'barter' ? ' barter' : ''}`);
const gsOffer = o => `${esc(gsWhere(o))}${gsSwap(o) ? `: <span title="${esc(o.wants.map(w => `${w.count}× ${w.name}`).join(', '))}">${esc(gsWants(o))}</span>` : ''}`;
// What would get him something he can't get yet: the two ways he's nearest to, a line each.
function gsWays(id) {
  const d = gsUi.data, sw = gsSwitches(), ways = [], off = ' (turned off above)';
  for (const o of GunPrices.ways(d.offers[id], sw)) {
    const quest = o.quest ? ` ${o.kind === 'craft' ? 'once you have' : 'after'} the quest ${d.quests[o.quest] ? esc(d.quests[o.quest]) : 'that unlocks it'}` : '';
    if (o.kind === 'trader') ways.push(`${esc(gsWhere(o))}${quest}: ${rub(o.price)}`);
    else if (o.kind === 'flea') ways.push(`Flea market${o.playerLevel ? ` from level ${o.playerLevel}` : ''}: ${rub(o.price)}${sw.flea ? '' : off}`);
    else ways.push(`${esc(gsWhere(o))}${quest}: ${esc(gsWants(o, true))}${!sw.barter ? off : o.ok ? ", which you'd have to find yourself" : ''}`);
  }
  if (ways.length) return ways.slice(0, 2);
  const n = gsUi.db.items.findIndex(i => i.id === id);
  const on = n < 0 ? [] : gsUi.db.kits.filter(k => k.game && k.parts.includes(n)).map(k => ({ k, o: GunPrices.later(d.offers[k.id], sw) })).filter(x => x.o);
  if (on.length) return [`Not sold separately, but it comes on the ${esc(gsKitName(on[0].k))} (${esc(gsWhere(on[0].o))}${on[0].o.price == null ? '' : `, ${rub(on[0].o.price)}`})`];
  return ['Nobody sells it, so you have to find it in raid'];
}
const gsLater = id => gsWays(id).join('<br>or ');
const gsEffect = it => [it.ergo ? `Ergonomics ${gsSigned(it.ergo)}` : '', it.recoil ? `Recoil ${gsSigned(it.recoil * 100, '%')}` : '', it.cap ? `${it.cap} rounds` : ''].filter(Boolean).join(' · ');
const gsSlotName = s => ({ Ubgl: 'Underbarrel launcher', 'Ch. Handle': 'Charging handle' }[s.name] || s.name);
const gsIcon = it => (it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : '<span class="gs-noimg"></span>');

function gsRender() {
  $('.gs').classList.remove('busy');
  $('.gs').classList.toggle('none', !gsUi.build);
  gsKitControl(); gsRenderAnswer(); gsRenderBuild(); gsRenderSide();
}

function gsRenderBuild() {
  const box = $('#gs-build');
  if (gsPictured()) { gsRenderView(); return; }
  $('.gs').classList.remove('view', 'noinfo', 'stack');
  if (!gsUi.build) { box.innerHTML = ''; return; }
  const req = gsReq(), sw = gsSwitches(), pins = new Set(gsPins()), kit = gsKit(), have = [...(kit?.parts || [])], rows = [];
  const visit = (node, path, depth) => {
    const it = gsItem(node.n);
    it.slots.forEach((s, k) => {
      const kid = node.kids[k];
      if (!kid) return;
      const p = [...path, k], x = gsItem(kid.n), i = have.indexOf(kid.n), offer = GunPrices.pick(gsUi.data.offers[x.id], gsSwitches());
      let from;
      if (i >= 0) { have.splice(i, 1); from = '<span class="muted">Comes with the gun</span>'; } else if (offer) from = `${rub(offer.cost)} <span class="muted">${gsOffer(offer)}</span>`;
      else {
        const b = sw.barter && (gsUi.data.offers[x.id] || []).find(o => gsSwap(o) && o.ok);
        from = `<span class="gs-cant">${b ? `${esc(gsWhere(b))}: find ${esc(gsWants(b))} yourself` : "Can't get it yet"}</span>`;
      }
      const wanted = req?.parts.includes(kid.n), tags = pins.has(kid.n) && !wanted ? `<button type="button" class="gs-unpin" data-unpin="${esc(x.id)}" title="Undo this swap and let the app choose again">Your swap ×</button>` : '';
      rows.push(`<div class="gs-row${gsUi.open === p.join('.') ? ' open' : ''}" style="--d:${depth}"><button type="button" class="gs-part" data-path="${p.join('.')}" title="Click to swap this part">${gsIcon(x)}<span class="gs-name"><small>${esc(gsSlotName(s))}${wanted ? ' <span class="tag kappa">Needed for the quest</span>' : ''}</small><b>${esc(x.name)}</b></span><span class="gs-effect muted">${gsEffect(x)}</span><span class="gs-from">${from}</span></button>${tags}</div>`);
      if (gsUi.open === p.join('.')) rows.push(`<div class="gs-picker" id="gs-picker" style="--d:${depth}"></div>`);
      visit(kid, p, depth + 1);
    });
    const empty = it.slots.map((s, k) => ({ s, k })).filter(({ s, k }) => !node.kids[k] && gsUi.db.lists[s.list].length);
    if (empty.length) {
      rows.push(`<div class="gs-empties" style="--d:${depth}"><span class="muted small">Empty slots on the ${depth ? esc(it.short) : 'gun'}:</span>${empty.map(({ s, k }) => { const p = [...path, k].join('.'); return `<button type="button" class="gs-empty${s.req ? ' need' : ''}${gsUi.open === p ? ' open' : ''}" data-path="${p}">+ ${esc(gsSlotName(s))}${s.req ? ' (required)' : ''}</button>`; }).join('')}</div>`);
      const p = empty.map(({ k }) => [...path, k].join('.')).find(p => p === gsUi.open);
      if (p) rows.push(`<div class="gs-picker" id="gs-picker" style="--d:${depth}"></div>`);
    }
  };
  visit(gsUi.build, [], 0);
  const gun = gsItem(gsUi.build.n);
  box.innerHTML = `<div class="gs-gun">${kit?.icon ? `<img src="${esc(kit.icon)}" alt="">` : gsIcon(gun)}<div><h3>${esc(gun.name)}</h3><span class="muted">${gun.caliber ? esc(gun.caliber) : ''}</span></div>${gsStep() ? (pins.size || gsUi.swapped ? '<button type="button" id="gs-reset">Undo my swaps</button>' : '') : `<span class="gs-gun-tools"><button type="button" id="gs-reset">Reset gun</button>${gsUi.saved.view === 'list' && gvRoom() >= GV_LEAST ? '<button type="button" id="gv-picture">Picture view</button>' : ''}</span>`}</div><h4 class="gs-list-head">Parts on the gun <small class="muted">Click one to swap it</small></h4>${rows.join('')}`;
  gsRenderPicker();
}

// ---- what else fits in the open slot
const gsPath = () => (gsUi.open === null ? null : gsUi.open.split('.').map(Number));
function gsSlot() {
  const path = gsPath(), up = path && Gunsmith.nodeAt(gsUi.build, path.slice(0, -1)), k = path?.at(-1);
  return up ? { up, k, slot: gsItem(up.n).slots[k], now: up.kids[k] || null, path } : null;
}
function gsCandidates() {
  const s = gsSlot(), kit = gsKit(), all = gsUi.db.lists[s.slot.list].filter(n => n !== s.now?.n);
  const can = all.filter(n => gsPrice(n) < GunPrices.MISSING || kit?.parts.includes(n));
  return { all, list: gsSwitches().now ? can : all, hidden: all.length - can.length };
}
function gsOpen(path) {
  if (gsUi.busy) return;
  gsUi.open = gsUi.open === path ? null : path;
  gsUi.others = new Map(); gsUi.othersDone = false; gsUi.filter = '';
  gsUi.seq++;
  gsRenderBuild();
  if (gsUi.open === null) { gsWorker().postMessage({ stop: true }); return; }
  const s = gsSlot(), { list } = gsCandidates(), byPrice = [...list].sort((a, b) => gsPrice(a) - gsPrice(b));
  if (s.now && !s.slot.req) byPrice.unshift(null);
  if (gsStep()) {
    // His other picks stay on; the one in this slot is what he's changing.
    const pins = gsPins().filter(n => n !== s.now?.n);
    gsWorker().postMessage({ others: gsUi.seq, step: gsStep(), sw: gsSwitches(), kit: gsUi.kit || null, gifts: gsStep().gifts, kitNow: gsUi.kitNow, pins, build: gsUi.build, path: s.path, list: byPrice });
    return;
  }
  const kit = gsPricedKit();
  for (const n of byPrice) {
    const b = n === null ? Gunsmith.drop(gsUi.build, s.path) : Gunsmith.swap(gsUi.db, gsUi.build, s.path, n, gsPrice) || Gunsmith.swap(gsUi.db, gsUi.build, s.path, n);
    const off = gsSettle(b, s.path);
    gsUi.others.set(n, { how: 'swap', build: b, kit: gsUi.kitNow, off, ...Gunsmith.bill(b, kit, gsPrice) });
  }
  gsUi.othersDone = true;
  gsRenderPicker();
}
// Takes off whatever can't stay on with the part in this slot, and says what went.
function gsSettle(build, path) {
  const off = [];
  for (let i = 0; i < 12; i++) {
    const mine = new Set(path.map((_, j) => Gunsmith.nodeAt(build, path.slice(0, j + 1))).filter(Boolean)), top = Gunsmith.nodeAt(build, path);
    if (top) for (const x of Gunsmith.walk(top)) mine.add(x.node);
    mine.add(build);
    const c = Gunsmith.clashes(gsUi.db, build)[0];
    if (!c) break;
    const go = !mine.has(c.b.node) ? c.b : !mine.has(c.a.node) ? c.a : null;
    if (!go) break;
    delete go.parent.kids[go.slot];
    off.push(go.n);
  }
  return off;
}

function gsRenderPicker() {
  const box = $('#gs-picker'), s = gsUi.open !== null && gsUi.build && gsSlot();
  if (!box || !s) return;
  const quest = !!gsStep(), { list, hidden } = gsCandidates(), now = Gunsmith.stats(gsUi.db, gsUi.build), nowCost = Gunsmith.bill(gsUi.build, gsPricedKit(), gsPrice).cost;
  const q = gsUi.filter.trim(), named = list.filter(n => !q || TextFind.has(gsItem(n).name, q) || TextFind.has(gsItem(n).short, q));
  const diff = (r, n) => {
    const t = Gunsmith.stats(gsUi.db, r.build), out = [];
    const add = (v, label, good, unit = '', d = 1) => { if (Math.abs(v) >= 0.05) out.push(`<span class="${good ? 'gs-up' : 'gs-down'}">${label} ${v > 0 ? '+' : '−'}${gsNum(Math.abs(v), d)}${unit}</span>`); };
    add(t.ergo - now.ergo, 'Ergonomics', t.ergo > now.ergo);
    add(t.recoil - now.recoil, 'Recoil', t.recoil < now.recoil, '', 0);
    add(t.weight - now.weight, 'Weight', t.weight < now.weight, ' kg', 2);
    const both = r.cost < GunPrices.MISSING && nowCost < GunPrices.MISSING, dc = r.cost - nowCost;
    if (both && Math.abs(dc) >= 1) out.push(`<span class="muted">Total cost ${dc > 0 ? '+' : '−'}${rub(Math.abs(dc))}</span>`);
    if (r.off?.length) out.push(`<span class="gs-down">Removes ${esc(gsAnd(r.off.map(x => gsItem(x).short)))}</span>`);
    const g = Gunsmith.gaps(gsUi.db, r.build);
    if (!quest && g.length) out.push(`<span class="gs-down">Then needs ${esc(gsAnd(g.map(x => gsA(gsSlotName(x.slot).toLowerCase()))))}</span>`);
    return out.join(' ') || (n === null ? '' : '<span class="muted">Same stats</span>');
  };
  // What else changes on the gun when this part goes on.
  const also = (r, n) => {
    const all = b => Gunsmith.walk(b).slice(1).map(p => p.n), left = all(gsUi.build), put = [];
    for (const x of all(r.build)) { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); else put.push(x); }
    const mine = put.indexOf(n), old = left.indexOf(s.now?.n);
    if (mine >= 0) put.splice(mine, 1);
    if (old >= 0) left.splice(old, 1);
    const say = l => esc(gsAnd(l.length > 4 ? [...l.slice(0, 3).map(x => gsItem(x).short), `${l.length - 3} more`] : l.map(x => gsItem(x).short)));
    const out = [put.length ? `adds ${say(put)}` : '', left.length ? `removes ${say(left)}` : ''].filter(Boolean);
    return out.length ? `<small class="gs-also">Also ${out.join(' and ')}</small>` : '';
  };
  // What the quest wouldn't take with this part on, a short sentence each.
  const why = (r, n) => {
    const w = r.why, out = [], fails = [];
    if (!w) return '';
    for (const x of w.rows) {
      if (x.key === 'cap' && !x.have) continue; // said as "no magazine"
      const stock = x.key === 'w' && n !== null && s.slot.key === 'mod_stock' && !gsItem(n).folds;
      if (x.key) fails.push(`${x.label} is ${gsVal(x.key, x.have)}, but the quest needs ${gsNeed(x)}.${stock ? " It may still pass if this stock folds. The app can't tell." : ''}`);
      else if (x.mag) out.push('The gun would have no magazine.');
      else out.push(x.cat ? `The quest needs ${esc(gsA(x.label.replace(/^Any /, '')))} on the gun.` : `The quest needs the ${esc(x.label)} on the gun.`);
    }
    out.unshift(...fails);
    if (w.clashes.length) out.push(gsDot(`Doesn't fit together with the ${esc(gsAnd(w.clashes.map(x => gsItem(x).short), 'or'))}`));
    if (w.gaps.length) out.push(`The gun would still need ${esc(gsAnd(w.gaps.map(g => gsA(g.toLowerCase()))))}.`);
    if (w.more) out.push(`${out.length ? 'To pass, the' : 'The'} build would need ${w.more} more ${w.more === 1 ? 'part' : 'parts'} you can't get yet.`);
    return out.join(' ') || "I couldn't find a passing build with this part.";
  };
  const row = n => {
    const r = gsUi.others.get(n), it = n === null ? null : gsItem(n), offer = it && GunPrices.pick(gsUi.data.offers[it.id], gsSwitches());
    const where = !it ? '' : offer ? `${rub(offer.cost)} <span class="muted">${gsOffer(offer)}</span>` : gsKit()?.parts.includes(n) ? '<span class="muted">Comes with the gun</span>' : `<span class="gs-cant">${gsLater(it.id)}</span>`;
    return `<button type="button" class="gs-opt" data-n="${n === null ? '' : n}"${r && r.how !== 'no' ? '' : ' disabled'}>${it ? gsIcon(it) : '<span class="gs-noimg"></span>'}<span class="gs-name"><b>${it ? esc(it.name) : 'Leave this slot empty'}</b><small class="gs-diff">${r && r.build ? diff(r, n) : it ? gsEffect(it) : ''}</small>${r && r.how === 'rebuild' ? also(r, n) : ''}${r && r.how === 'no' ? `<small class="gs-why">${why(r, n)}</small>` : ''}</span><span class="gs-from">${where}</span></button>`;
  };
  const cost = n => gsUi.others.get(n)?.cost ?? Infinity, order = l => l.sort((a, b) => (a === null ? -1 : b === null ? 1 : quest ? cost(a) - cost(b) : gsPrice(a) - gsPrice(b)));
  const how = h => order([...(gsUi.others.has(null) && !q ? [null] : []), ...named].filter(n => gsUi.others.get(n)?.how === h));
  const part = (title, l, open = true) => (l.length ? `<details${open ? ' open' : ''}><summary>${title} (${l.length})</summary>${l.slice(0, 80).map(row).join('')}${l.length > 80 ? `<p class="muted small">${l.length - 80} more not shown. Use the search to find them.</p>` : ''}</details>` : '');
  const left = quest && !gsUi.othersDone ? list.length + (gsUi.others.has(null) ? 1 : 0) - gsUi.others.size : 0;
  const keepOpen = box.querySelector('details.gs-no')?.open;
  const at = box.querySelector('.gs-list')?.scrollTop || 0, typing = document.activeElement?.id === 'gs-find';
  const swap = how('swap'), re = how('rebuild'), no = how('no');
  const body = quest
    ? `${part('Passes the quest', swap)}${part('Passes, but changes other parts too', re)}${left > 0 ? `<p class="muted small">Checking ${left} more ${left === 1 ? 'part' : 'parts'}...</p>` : !swap.length && !re.length ? `<p class="muted">${hidden && gsSwitches().now ? 'No other part you can get for this slot passes the quest.' : 'No other part in this slot passes the quest.'}</p>` : ''}${part("Doesn't pass the quest", no, !!keepOpen).replace('<details', '<details class="gs-no"')}`
    : swap.map(row).join('') || `<p class="muted">${q ? 'No part here matches your search.' : 'No other part to show for this slot.'}</p>`;
  box.innerHTML = `<div class="gs-pick-head"><b>${esc(gsSlotName(s.slot))}</b> <span class="muted">${s.now ? `On the gun now: ${esc(gsItem(s.now.n).name)}` : 'Empty now'}</span><input type="search" id="gs-find" placeholder="Search parts" value="${esc(gsUi.filter)}" autocomplete="off"><button type="button" id="gs-close">Close</button></div>
    <div class="gs-list">${body}</div>${hidden && gsSwitches().now ? `<p class="muted small">${hidden} more ${hidden === 1 ? 'part fits' : 'parts fit'} here, but you can't get ${hidden === 1 ? 'it' : 'them'} yet. Untick "Only parts I can get now" to see ${hidden === 1 ? 'it' : 'them'}.</p>` : ''}`;
  box.querySelector('.gs-list').scrollTop = at;
  if (typing) { const f = $('#gs-find'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
}

function gsTake(n) {
  const r = gsUi.others.get(n);
  if (!r?.build) return;
  const s = gsSlot(), step = gsStep(), was = s.now ? gsItem(s.now.n).id : null;
  if (step) {
    const pins = new Set(gsUi.saved.pins[step.id] || []);
    pins.delete(was);
    if (n !== null) pins.add(gsItem(n).id);
    gsUi.saved.pins[step.id] = [...pins];
  }
  gsUi.build = r.build; gsUi.kitNow = r.kit; gsUi.swapped = true;
  if (gsUi.result) gsUi.result = { ...gsUi.result, build: r.build };
  if (r.off?.length) toast(`Removed ${gsAnd(r.off.map(x => gsItem(x).short))}, because ${r.off.length > 1 ? "they don't" : "it doesn't"} fit together with the new part.`);
  gsUi.open = null; gsUi.seq++;
  gsSave(); gsRender();
}

// ---- the answer on top, then what to buy, what the quest asks for and the gun's stats
const gsVal = (key, v) => ({ ergo: gsNum(v), recoil: gsNum(v), weight: `${gsNum(v, 2)} kg`, cap: `${v} rounds`, range: `${v} m`, w: `${v} ${v === 1 ? 'cell' : 'cells'}`, h: `${v} ${v === 1 ? 'cell' : 'cells'}` }[key]);
const gsNeed = x => `${gsVal(x.key, x.want)} or ${x.op === '<=' ? 'less' : 'more'}`;
const gsBuyLine = (icon, name, how) => `<div class="gs-buy">${icon ? `<img src="${esc(icon)}" alt="" loading="lazy">` : '<span class="gs-noimg"></span>'}<span>${esc(name)}<small>${how}</small></span></div>`;
const gsCash = o => `${rub(o.cost)} <span class="muted">${gsOffer(o)}</span>`;
const gsPartLine = n => { const it = gsItem(n), o = GunPrices.pick(gsUi.data.offers[it.id], gsSwitches()); return gsBuyLine(it.icon, it.name, o ? gsCash(o) : `<span class="gs-cant">${gsLater(it.id)}</span>`); };
const gsKitLine = (kit, gun) => gsBuyLine(kit?.icon || gun.icon, kit ? gsKitName(kit) : gun.name, kit?.gift ? '<span class="muted">Free, the quest gives it to you</span>' : kit?.offer ? gsCash(kit.offer) : `<span class="gs-cant">${gsLater(kit?.id)}</span>`);

// What the build costs: { kit, buy, left, have: what he can get now costs, lack: what he can't get }.
function gsBill() {
  const kit = gsPricedKit(), bill = Gunsmith.bill(gsUi.build, kit, gsPrice), no = n => gsPrice(n) >= GunPrices.MISSING, kitNo = !!kit && kit.cost >= GunPrices.MISSING;
  return { kit, kitNo, buy: bill.buy, left: bill.left, lack: [...(kitNo ? [{ ...kit, name: gsKitName(kit) }] : []), ...bill.buy.filter(no).map(gsItem)],
    have: bill.buy.filter(n => !no(n)).reduce((s, n) => s + gsPrice(n), 0) + (kit && !kitNo ? kit.cost : 0) };
}

// The nearest he can build today when nothing he can get passes: what it falls short on and what goes on it.
function gsCloseBox(close) {
  if (!close?.fails.length) return '';
  const kit = GunPrices.kits(gsUi.db, gsUi.data.offers, gsSwitches(), close.build.n, gsStep()?.gifts || [], close.kit)[0], bill = Gunsmith.bill(close.build, kit, gsPrice);
  const short = close.fails.map(x => `<li>${x.key ? `${esc(x.label)}: <b>${gsVal(x.key, x.have)}</b> (needs ${gsNeed(x)})` : x.mag ? 'It has no magazine' : `It doesn't have ${esc(x.cat ? gsA(x.label.replace(/^Any /, '')) : `the ${x.label}`)}`}</li>`);
  return `<details class="gs-close"><summary>Closest build you can make now (${rub(bill.cost)})</summary><p>It won't pass the quest yet. This is what's wrong with it:</p><ul>${short.join('')}</ul>
    <div class="gs-buys">${gsKitLine(kit, gsItem(close.build.n))}${bill.buy.map(gsPartLine).join('')}</div></details>`;
}

function gsRenderAnswer() {
  const box = $('#gs-answer'), step = gsStep(), sw = gsSwitches(), d = gsUi.data, r = gsUi.result, pins = gsPins(), mine = pins.length > 0 || gsUi.swapped;
  const say = (kind, title, text = '') => { box.innerHTML = `<div class="gs-verdict ${kind}"><b>${title}</b>${text}</div>`; };
  if (!gsUi.build) {
    say('bad', r?.why === 'error' ? 'Something went wrong' : 'No build found', `<p>${pins.length ? `I couldn't find a build that passes with the ${pins.length === 1 ? 'part' : 'parts'} you swapped in.`
      : r?.why === 'nogun' || r?.why === 'unknownpart' ? "tarkov.dev doesn't have data yet for this gun, or for a part the quest needs."
        : r?.why === 'error' ? `The search for a build stopped with an error: ${esc(r.error)}` : "I couldn't find a build that passes, even with every part in the game."}</p>${pins.length ? '<button type="button" id="gs-reset">Undo my swaps</button>' : ''}`);
    return;
  }
  const c = Gunsmith.check(gsUi.db, gsUi.build, gsReq());
  if (!step) {
    if (c.gaps.length) say('warn', 'This gun is missing a part it needs', `<p>Add ${esc(gsAnd(c.gaps.map(g => gsA(gsSlotName(g.slot).toLowerCase()))))}.</p>`); else box.innerHTML = '';
    return;
  }
  if (!c.ok) { say('bad', "This build doesn't pass the quest"); return; } // can't happen from the search; said plainly if it ever does
  const bill = gsBill(), lack = bill.lack;
  if (lack.length) {
    const sure = r?.proven && !mine;
    say('warn', sure ? "You can't build this yet" : "You can't get every part of this build yet", `<p>This build passes the quest, but you can't get ${lack.length > 1 ? `these ${lack.length} things` : bill.kitNo ? 'this gun' : 'this part'} yet:</p>
      <div class="gs-buys">${lack.map(x => gsBuyLine(x.icon, x.name, `<span class="gs-cant">${gsLater(x.id)}</span>`)).join('')}</div>
      ${sure && lack.length > 1 && r.fewest ? `<p class="muted">Every build that passes needs at least ${lack.length} things you can't get yet.</p>` : !sure && !mine ? '<p class="muted">There may be a build you can make now, but I couldn\'t find one.</p>' : ''}${gsCloseBox(mine ? null : r?.close)}`);
    return;
  }
  // With everyone's offers counted, how much of it he can't get yet.
  const mineNow = { ...sw, now: true }, cant = id => !GunPrices.pick(d.offers[id], mineNow);
  const locked = sw.now ? 0 : bill.buy.filter(n => cant(gsItem(n).id)).length + (bill.kit && !bill.kit.gift && cant(bill.kit.id) ? 1 : 0);
  const cost = bill.have ? `for ${rub(bill.have)}` : 'for free', what = mine ? 'It passes the quest with your swaps.' : `It passes the quest, and it's the cheapest build I found with what you can get now.`;
  say('good', locked ? `This build passes and costs ${rub(bill.have)}` : `You can build this now ${cost}`, `<p>${locked ? `${mine ? '' : "It's the cheapest build I found. "}You can't get ${locked === 1 ? '1 of its parts' : `${locked} of its parts`} yet. To leave those out, tick "Only parts I can get now".` : what}</p>`);
}

function gsRenderSide() {
  const side = $('#gs-side'), step = gsStep(), req = gsReq();
  // What the quest asks for: the numbers against the build's own, then the parts that have to be on it.
  const wants = c => {
    const rows = c ? c.rows : [...req.rules.map(x => ({ key: x.key, label: x.label, op: x.op, want: x.value })), ...req.parts.map(n => ({ label: n === undefined ? 'A part tarkov.dev has no data for' : gsItem(n).name })), ...req.cats.map(x => ({ label: `Any ${x.name}` }))];
    const mark = x => (c ? (x.ok ? 'ok' : 'no') : 'plain'), nums = rows.filter(x => x.key), parts = rows.filter(x => !x.key);
    return `<h4>Quest requirements</h4>${nums.length ? `<table class="gs-req"><thead><tr><th></th><th>Quest needs</th>${c ? '<th>This build</th>' : ''}</tr></thead><tbody>${nums.map(x => `<tr class="${mark(x)}"><td${x.key === 'recoil' ? ' title="Vertical and horizontal recoil added together"' : ''}>${esc(x.label)}</td><td>${gsNeed(x)}</td>${c ? `<td>${gsVal(x.key, x.have)}${x.fold ? ' <small>folded</small>' : ''}</td>` : ''}</tr>`).join('')}</tbody></table>` : ''}
      ${parts.length ? `<p class="gs-must">Must be on the gun:</p><ul class="gs-checks">${parts.map(x => `<li class="${mark(x)}">${esc(x.label)}</li>`).join('')}</ul>` : ''}`;
  };
  if (!gsUi.build) { side.innerHTML = step && req ? wants(null) : ''; return; }
  const bill = gsBill(), c = Gunsmith.check(gsUi.db, gsUi.build, req), t = c.stats, sw = gsSwitches();
  const before = step ? [...(c.rows.some(x => x.fold) ? ['<b>Fold the stock.</b> The gun is too wide with it open.'] : []), "Unload the gun. The weight here doesn't include ammo.",
    ...(req.durability ? [`Check that the gun has at least ${req.durability} durability.`] : []),
    ...req.unread.map(u => `<span class="gs-cant">Check the quest's ${{ accuracy: 'accuracy requirement', muzzleVelocity: 'muzzle velocity requirement' }[u] || 'list of parts to choose from'} yourself. The app can't.</span>`)] : [];
  const numbers = `<div class="gs-stats">${[['Ergonomics', gsNum(t.ergo)], ['Vertical recoil', gsNum(t.rv, 0)], ['Horizontal recoil', gsNum(t.rh, 0)], ['Weight', `${gsNum(t.weight, 2)} kg`], ['Magazine', t.cap ? `${t.cap} rounds` : 'None'], ['Sighting range', `${t.range} m`], ['Size', `${t.w}×${t.h} cells`]].map(([k, v]) => `<span class="muted">${k}</span><b>${v}</b>`).join('')}</div>`;
  const can = bill.buy.filter(n => gsPrice(n) < GunPrices.MISSING).sort((a, b) => gsPrice(b) - gsPrice(a)), lack = bill.lack;
  const swaps = [...bill.buy.map(n => GunPrices.pick(gsUi.data.offers[gsItem(n).id], sw)), bill.kit?.offer].some(o => o?.wants);
  const off = bill.left.map(n => gsItem(n).name); // came with the gun, not on this build
  const list = `<h4>Shopping list</h4><div class="gs-total">${rub(bill.have)} <small class="muted">${lack.length ? 'for what you can get now' : 'total'}</small></div>
    ${bill.kitNo ? '' : gsKitLine(bill.kit, gsItem(gsUi.build.n))}${can.map(gsPartLine).join('')}
    ${!lack.length ? '' : step ? `<p class="gs-cant">Plus the ${lack.length === 1 ? 'one thing' : `${lack.length} things`} at the top that you can't get yet.</p>` : `<p class="gs-must">You can't get ${lack.length === 1 ? 'this' : 'these'} yet:</p>${lack.map(x => gsBuyLine(x.icon, x.name, `<span class="gs-cant">${gsLater(x.id)}</span>`)).join('')}`}
    ${off.length > 3 ? `<details class="gs-off"><summary>Take ${off.length} parts off the gun</summary><ul class="gs-todo">${off.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : off.length ? `<p>Take off the gun: ${esc(gsAnd(off))}</p>` : ''}
    ${swaps ? '<p class="muted small">Prices for barters and crafts are what the items cost to buy.</p>' : ''}${gsUi.data.error ? `<p class="muted small">This data may be out of date: ${esc(gsUi.data.error)}</p>` : ''}`;
  side.innerHTML = step ? `${list}${wants(c)}<h4>Before you hand it in</h4><ul class="gs-todo">${before.map(x => `<li>${x}</li>`).join('')}</ul><details class="gs-more"><summary>All gun stats</summary>${numbers}</details>`
    : `<h4>Gun stats</h4>${numbers}${list}`;
}

// ---- clicks
$('#gs-quest').addEventListener('change', e => {
  gsUi.picked = true; gsUi.kit = '';
  gsUi.choice = { quest: e.target.value };
  gsControls(); gsRebuild();
});
// Between a quest's build, the last one he had open, and any gun, the one he's looking at.
$('#gs-kind-quest').addEventListener('click', () => {
  if (!gsUi.db || gsStep() || !gsUi.data.steps.length) return;
  gsUi.picked = true; gsUi.kit = '';
  gsUi.choice = { quest: (gsUi.data.steps.find(s => s.id === gsUi.quest) || gsUi.data.steps.find(s => s.status === 'active') || gsUi.data.steps[0]).id };
  gsControls(); gsRebuild();
});
$('#gs-kind-gun').addEventListener('click', () => {
  if (!gsUi.db || !gsStep()) return;
  const gun = gsUi.build ? gsItem(gsUi.build.n).id : gsStep().gun;
  gsUi.picked = true; gsUi.kit = ''; gsUi.quest = gsUi.choice.quest;
  gsUi.choice = { gun: gsUi.db.items.some(i => i.gun && i.id === gun) ? gun : gsUi.db.items[0].id };
  gsControls(); gsRebuild();
});
$('#gs-gun').addEventListener('change', e => { gsUi.picked = true; gsUi.kit = ''; gsUi.choice = { gun: e.target.value }; gsRebuild(); });
$('#gs-kit').addEventListener('change', e => { gsUi.kit = e.target.value; gsRebuild({ fresh: true }); });
for (const id of ['now', 'flea', 'barter']) $(`#gs-${id}`).addEventListener('change', () => { if (!gsUi.db) return; gsUi.price = null; if (gsStep()) gsRebuild(); else { gsUi.open = null; gsSave(); gsRender(); } });
$('#gs-traders').addEventListener('change', async e => {
  const sel = e.target.closest('select[data-trader]');
  if (sel) await api('/api/trades/traders', { method: 'POST', body: JSON.stringify({ mode: app.mode, levels: { [sel.dataset.trader]: Number(sel.value) } }) });
});
$('#tab-gunsmith').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const step = gsStep();
  if (b.dataset.unpin) { gsUi.saved.pins[step.id] = (gsUi.saved.pins[step.id] || []).filter(id => id !== b.dataset.unpin); gsRebuild(); }
  else if (b.id === 'gs-reset') { if (step) delete gsUi.saved.pins[step.id]; else delete gsUi.saved.guns[gsUi.choice.gun]; gsRebuild({ fresh: true }); }
  else if (b.id === 'gs-close') gsOpen(gsUi.open);
  else if (b.dataset.path !== undefined) gsOpen(b.dataset.path);
  else if (b.classList.contains('gs-opt')) gsTake(b.dataset.n === '' ? null : Number(b.dataset.n));
});
$('#gs-build').addEventListener('input', e => { if (e.target.id === 'gs-find') { gsUi.filter = e.target.value; gsRenderPicker(); } });
document.querySelector('.tabs button[data-tab="gunsmith"]').addEventListener('click', loadGunsmith); // prices move
if (gsShowing()) loadGunsmith();
