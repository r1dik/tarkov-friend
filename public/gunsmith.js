'use strict';
// Gunsmith tab. The user, Dec 27: a gun builder with every attachment, a switch for only what his traders sell, the
// Gunsmith quests in a drop-down with a build that passes and what else could go there, and where to get each part.
const gsUi = { data: null, db: null, mode: null, stale: true, worker: null, seq: 0, timer: null, choice: null, kit: '', build: null, kitNow: null, result: null, busy: false,
  open: null, others: new Map(), othersDone: false, filter: '', price: null, saved: null, picked: false };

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
  } catch (err) { $('#gs-build').innerHTML = `<p class="muted">Couldn't load guns and attachments: ${esc(err.message)}</p>`; $('#gs-side').innerHTML = ''; }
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
  w.onerror = e => { gsUi.busy = false; $('#gs-side').innerHTML = `<p class="muted">The build search stopped: ${esc(e.message || 'unknown error')}</p>`; };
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
  $('#gs-mode').textContent = MODE_LABEL[d.mode] || d.mode;
  const twice = new Set(d.steps.map(s => s.name).filter((n, i, all) => all.indexOf(n) !== i));
  const short = new Map(items.filter(i => i.gun).map(i => [i.id, i.short]));
  const opt = s => `<option value="${esc(s.id)}">${esc(s.name)}${s.oldPart ? ` (used to be Part ${s.oldPart})` : ''}${twice.has(s.name) || !s.name.includes(short.get(s.gun)) ? `: ${esc(short.get(s.gun) || 'a gun tarkov.dev has no data for')}` : ''}${s.status === 'active' ? ' · active' : s.status === 'done' ? ' · done' : ''}</option>`;
  const gs = d.steps.filter(s => /^Gunsmith/.test(s.name)), rest = d.steps.filter(s => !/^Gunsmith/.test(s.name));
  $('#gs-quest').innerHTML = `<option value="">Any gun I like</option><optgroup label="Gunsmith quests">${gs.map(opt).join('')}</optgroup>${rest.length ? `<optgroup label="Other quests that want a gun built">${rest.map(opt).join('')}</optgroup>` : ''}`;
  $('#gs-quest').value = gsUi.choice.quest || '';
  const by = {};
  for (const i of items) if (i.gun) (by[i.caliber || 'Other'] ||= []).push(i);
  $('#gs-gun').innerHTML = Object.entries(by).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([c, list]) => `<optgroup label="${esc(c)}">${list.sort((a, b) => a.short.localeCompare(b.short, 'en', { numeric: true })).map(i => `<option value="${esc(i.id)}">${esc(i.short)}</option>`).join('')}</optgroup>`).join('');
  $('#gs-gun-row').hidden = !!gsUi.choice.quest;
  if (gsUi.choice.gun) $('#gs-gun').value = gsUi.choice.gun;
  $('#gs-traders').innerHTML = d.traders.filter(t => t.max > 1).map(t => {
    const lv = d.traderLevels[t.id] || 1;
    return `<label class="trader-lv">${esc(t.name)} <select data-trader="${esc(t.id)}">${Array.from({ length: t.max }, (_, i) => `<option value="${i + 1}"${i + 1 === lv ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>`;
  }).join('');
  $('#gs-flea-note').textContent = d.fleaShut ? "The season's flea isn't open yet, so only traders count." : d.playerLevel < d.fleaLevel ? `Your flea opens at level ${d.fleaLevel} (you're ${d.playerLevel}, set in Settings).` : '';
  gsKitControl();
}
function gsKitControl() {
  const gun = gsStep() ? gsReq().gun : gsUi.db.items.findIndex(i => i.id === gsUi.choice.gun);
  const sw = gsSwitches(), gifts = gsStep()?.gifts || [];
  const list = gsUi.db.kits.filter(k => k.gun === gun).map(k => GunPrices.kits(gsUi.db, gsUi.data.offers, sw, gun, gifts, k.id)[0]).sort((a, b) => a.cost - b.cost);
  const label = k => `${k.id === gsItem(gun)?.id ? `${k.name} (as sold on its own)` : k.name.replace(gsItem(gun)?.name || '', '').trim() || k.name}: ${k.gift ? 'comes with the quest' : k.offer ? `${rub(k.cost)}, ${k.offer.where}${k.offer.level ? ` ${k.offer.level}` : ''}${k.offer.kind === 'barter' || k.offer.kind === 'craft' ? ` ${k.offer.kind}` : ''}` : "can't get it now"}`;
  const shown = list.filter(k => k.game || k.offer);
  $('#gs-kit').innerHTML = `<option value="">Cheapest way to get it</option>${shown.map(k => `<option value="${esc(k.id)}">${esc(label(k))}</option>`).join('')}`;
  if (!shown.some(k => k.id === gsUi.kit)) gsUi.kit = '';
  $('#gs-kit').value = gsUi.kit;
}

// A build for what's picked: searched for a quest, the gun as it comes (or as he left it) otherwise.
function gsRebuild({ fresh = false } = {}) {
  gsUi.open = null; gsUi.result = null; gsUi.price = null;
  const step = gsStep(), sw = gsSwitches();
  gsUi.seq++;
  if (step) {
    gsUi.busy = true;
    gsWorker().postMessage({ find: gsUi.seq, step, sw, kit: gsUi.kit || null, gifts: step.gifts, pins: gsPins() });
    clearTimeout(gsUi.wait);
    gsUi.wait = setTimeout(() => { if (gsUi.busy) $('#gs-side').innerHTML = '<p class="muted">Looking for a build that passes...</p>'; }, 200);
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

// Where an offer is and what it takes: "Skier 2", "Flea", "Mechanic 1 barter: 1× HDD".
const gsWants = o => o.wants.map(w => `${w.count}× ${w.short}`).join(', ');
const gsSwap = o => o.kind === 'barter' || o.kind === 'craft';
const gsOffer = o => (o.kind === 'flea' ? 'Flea' : `${esc(o.where)} ${o.level}${gsSwap(o) ? ` ${o.kind}: <span title="${esc(o.wants.map(w => `${w.count}× ${w.name}`).join(', '))}">${esc(gsWants(o))}</span>` : ''}`);
// Why he can't get something now, and what would get it: the two ways he's nearest to.
function gsLater(id) {
  const d = gsUi.data, sw = gsSwitches(), ways = [];
  for (const o of GunPrices.ways(d.offers[id], sw)) {
    const quest = o.quest ? ` ${o.kind === 'craft' ? 'once you have' : 'after'} the quest ${d.quests[o.quest] ? esc(d.quests[o.quest]) : 'that unlocks it'}` : '';
    if (o.kind === 'trader') ways.push(`${esc(o.where)} ${o.level}${quest} for ${rub(o.price)}`);
    else if (o.kind === 'flea') ways.push(`${rub(o.price)} on the flea${o.playerLevel ? ` from level ${o.playerLevel}` : sw.flea ? '' : ' (switched off above)'}`);
    else ways.push(`${esc(o.where)} ${o.level} ${o.kind}${quest}: ${esc(gsWants(o))}${o.ok && sw.barter ? ' (you\'d have to find these)' : ''}`);
  }
  if (ways.length) return ways.slice(0, 2).join(', or ');
  const n = gsUi.db.items.findIndex(i => i.id === id);
  const on = n < 0 ? [] : gsUi.db.kits.filter(k => k.game && k.parts.includes(n)).map(k => ({ k, o: GunPrices.later(d.offers[k.id], sw) })).filter(x => x.o);
  if (on.length) return `not sold on its own; it comes on the ${esc(on[0].k.name)} (${esc(on[0].o.where)}${on[0].o.level ? ` ${on[0].o.level}` : ''}, ${rub(on[0].o.price)})`;
  return 'nobody sells it, so find it in raids';
}
const gsEffect = it => [it.ergo ? `ergo ${gsSigned(it.ergo)}` : '', it.recoil ? `recoil ${gsSigned(it.recoil * 100, '%')}` : '', it.cap ? `${it.cap} rounds` : ''].filter(Boolean).join(' · ');
const gsSlotName = s => ({ Ubgl: 'Underbarrel launcher', 'Ch. Handle': 'Charging handle' }[s.name] || s.name);
const gsIcon = it => (it.icon ? `<img src="${esc(it.icon)}" alt="" loading="lazy">` : '<span class="gs-noimg"></span>');

function gsRender() {
  gsKitControl(); gsRenderBuild(); gsRenderSide();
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
      if (i >= 0) { have.splice(i, 1); from = '<span class="muted">comes on the gun</span>'; } else if (offer) from = `${rub(offer.cost)} <span class="muted">${gsOffer(offer)}</span>`;
      else {
        const b = sw.barter && (gsUi.data.offers[x.id] || []).find(o => gsSwap(o) && o.ok);
        from = '<span class="gs-cant">can\'t get it now</span>';
        if (b) from = `<span class="gs-cant">${b.kind === 'craft' ? `craft in the ${esc(b.where)}` : `barter at ${esc(b.where)}`}: find ${esc(gsWants(b))}</span>`;
      }
      const wanted = req?.parts.includes(kid.n), tags = pins.has(kid.n) && !wanted ? `<button type="button" class="gs-unpin" data-unpin="${esc(x.id)}" title="Let the app pick this part again">your pick ×</button>` : '';
      rows.push(`<div class="gs-row${gsUi.open === p.join('.') ? ' open' : ''}" style="--d:${depth}"><button type="button" class="gs-part" data-path="${p.join('.')}" title="See what else fits here">${gsIcon(x)}<span class="gs-name"><small>${esc(gsSlotName(s))}${wanted ? ' <span class="tag kappa">the quest wants this</span>' : ''}</small><b>${esc(x.name)}</b></span><span class="gs-effect muted">${gsEffect(x)}</span><span class="gs-from">${from}</span></button>${tags}</div>`);
      if (gsUi.open === p.join('.')) rows.push(`<div class="gs-picker" id="gs-picker" style="--d:${depth}"></div>`);
      visit(kid, p, depth + 1);
    });
    const empty = it.slots.map((s, k) => ({ s, k })).filter(({ s, k }) => !node.kids[k] && gsUi.db.lists[s.list].length);
    if (empty.length) {
      rows.push(`<div class="gs-empties" style="--d:${depth}">${empty.map(({ s, k }) => { const p = [...path, k].join('.'); return `<button type="button" class="gs-empty${s.req ? ' need' : ''}${gsUi.open === p ? ' open' : ''}" data-path="${p}">+ ${esc(gsSlotName(s))}${s.req ? ' (needed)' : ''}</button>`; }).join('')}<span class="muted small">${depth ? `on the ${esc(it.short)}` : 'on the gun'}</span></div>`);
      const p = empty.map(({ k }) => [...path, k].join('.')).find(p => p === gsUi.open);
      if (p) rows.push(`<div class="gs-picker" id="gs-picker" style="--d:${depth}"></div>`);
    }
  };
  visit(gsUi.build, [], 0);
  const gun = gsItem(gsUi.build.n);
  box.innerHTML = `<div class="gs-gun">${kit?.icon ? `<img src="${esc(kit.icon)}" alt="">` : gsIcon(gun)}<div><h3>${esc(gun.name)}</h3><span class="muted">${gun.caliber ? esc(gun.caliber) : ''}</span></div>${gsStep() ? (pins.size ? '<button type="button" id="gs-reset">Undo my picks</button>' : '') : `<span class="gs-gun-tools"><button type="button" id="gs-reset">Back to how it comes</button>${gsUi.saved.view === 'list' && gvRoom() >= GV_LEAST ? '<button type="button" id="gv-picture">Show as a picture</button>' : ''}</span>`}</div>${rows.join('')}`;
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
    add(t.ergo - now.ergo, 'ergo', t.ergo > now.ergo);
    add(t.recoil - now.recoil, 'recoil', t.recoil < now.recoil, '', 0);
    add(t.weight - now.weight, 'weight', t.weight < now.weight, ' kg', 2);
    const both = r.cost < GunPrices.MISSING && nowCost < GunPrices.MISSING, dc = r.cost - nowCost;
    if (both && Math.abs(dc) >= 1) out.push(`<span class="muted">${dc > 0 ? '+' : '−'}${rub(Math.abs(dc))} in all</span>`);
    if (r.off?.length) out.push(`<span class="gs-down">takes off ${esc(r.off.map(x => gsItem(x).short).join(', '))}</span>`);
    const g = Gunsmith.gaps(gsUi.db, r.build);
    if (!quest && g.length) out.push(`<span class="gs-down">still needs ${esc(g.map(x => x.slot.name.toLowerCase()).join(', '))}</span>`);
    return out.join(' ') || (n === null ? '' : '<span class="muted">same numbers</span>');
  };
  // What the quest wouldn't take with this part on, in the same words as the quest's own list.
  const why = (r, n) => {
    const w = r.why, out = [];
    if (!w) return '';
    for (const x of w.rows) {
      if (x.key === 'cap' && !x.have) continue; // said as "no magazine"
      const stock = x.key === 'w' && n !== null && s.slot.key === 'mod_stock' && !gsItem(n).folds;
      out.push(x.key ? `${x.label.replace(' (vertical + horizontal)', '').toLowerCase()} ${gsVal(x.key, x.have)}, needs ${x.op === '<=' ? 'at most' : 'at least'} ${gsVal(x.key, x.want)}${stock ? " (the app doesn't know whether this stock folds)" : ''}` : x.mag ? 'no magazine' : `the quest wants ${x.cat ? `one (${esc(x.label.replace(/^Any /, ''))})` : `the ${esc(x.label)}`} on it`);
    }
    if (w.clashes.length) out.push(`doesn't go with the ${esc(w.clashes.map(x => gsItem(x).short).join(', '))}`);
    if (w.gaps.length) out.push(`needs a ${esc(w.gaps.join(', ').toLowerCase())}`);
    if (!out.length && !w.more) return 'no build with it passes';
    return `${out.length ? `On this build: ${out.join('; ')}` : ''}${w.more ? `${out.length ? '. ' : ''}To pass, it takes ${w.more} more ${w.more === 1 ? 'part' : 'parts'} you can't get now` : ''}`;
  };
  const row = n => {
    const r = gsUi.others.get(n), it = n === null ? null : gsItem(n), offer = it && GunPrices.pick(gsUi.data.offers[it.id], gsSwitches());
    const where = !it ? '' : offer ? `${rub(offer.cost)} <span class="muted">${gsOffer(offer)}</span>` : gsKit()?.parts.includes(n) ? '<span class="muted">comes on the gun</span>' : `<span class="gs-cant">${gsLater(it.id)}</span>`;
    return `<button type="button" class="gs-opt" data-n="${n === null ? '' : n}"${r && r.how !== 'no' ? '' : ' disabled'}>${it ? gsIcon(it) : '<span class="gs-noimg"></span>'}<span class="gs-name"><b>${it ? esc(it.name) : 'Leave it empty'}</b><small class="gs-diff">${r && r.build ? diff(r, n) : it ? gsEffect(it) : ''}</small>${r && r.how === 'no' ? `<small class="gs-why">${why(r, n)}</small>` : ''}</span><span class="gs-from">${where}</span></button>`;
  };
  const cost = n => gsUi.others.get(n)?.cost ?? Infinity, order = l => l.sort((a, b) => (a === null ? -1 : b === null ? 1 : quest ? cost(a) - cost(b) : gsPrice(a) - gsPrice(b)));
  const how = h => order([...(gsUi.others.has(null) && !q ? [null] : []), ...named].filter(n => gsUi.others.get(n)?.how === h));
  const part = (title, l, open = true) => (l.length ? `<details${open ? ' open' : ''}><summary>${title} (${l.length})</summary>${l.slice(0, 80).map(row).join('')}${l.length > 80 ? `<p class="muted small">${l.length - 80} more. Search to narrow it down.</p>` : ''}</details>` : '');
  const left = quest && !gsUi.othersDone ? list.length + (gsUi.others.has(null) ? 1 : 0) - gsUi.others.size : 0;
  const keepOpen = box.querySelector('details.gs-no')?.open;
  const at = box.querySelector('.gs-list')?.scrollTop || 0, typing = document.activeElement?.id === 'gs-find';
  const swap = how('swap'), re = how('rebuild'), no = how('no');
  const body = quest
    ? `${part('Fits and still passes', swap)}${part('Passes when other parts change too', re)}${left > 0 ? `<p class="muted small">Checking ${left} more...</p>` : !swap.length && !re.length ? '<p class="muted">Nothing else here passes the quest.</p>' : ''}${part(gsSwitches().now ? 'You can get these, but the gun would fail the quest' : 'The gun would fail the quest with these', no, !!keepOpen).replace('<details', '<details class="gs-no"')}`
    : swap.map(row).join('') || '<p class="muted">Nothing to show.</p>';
  box.innerHTML = `<div class="gs-pick-head"><b>${esc(gsSlotName(s.slot))}</b> <span class="muted">${s.now ? `now ${esc(gsItem(s.now.n).name)}` : 'empty now'}</span><input type="search" id="gs-find" placeholder="Search these parts" value="${esc(gsUi.filter)}" autocomplete="off"><button type="button" id="gs-close">Close</button></div>
    <div class="gs-list">${body}</div>${hidden && gsSwitches().now ? `<p class="muted small">${hidden} more ${hidden === 1 ? 'part fits' : 'parts fit'} that you can't get now. Untick "Only what I can get now" to see ${hidden === 1 ? 'it' : 'them'} and where to get ${hidden === 1 ? 'it' : 'them'}.</p>` : ''}`;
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
  gsUi.build = r.build; gsUi.kitNow = r.kit;
  if (gsUi.result) gsUi.result = { ...gsUi.result, build: r.build };
  if (r.off?.length) toast(`Took off ${r.off.map(x => gsItem(x).short).join(', ')}: ${r.off.length > 1 ? "they don't" : "it doesn't"} go with this part.`);
  gsUi.open = null; gsUi.seq++;
  gsSave(); gsRender();
}

// ---- the quest's list, the gun's numbers and what to buy
const gsVal = (key, v) => ({ ergo: gsNum(v), recoil: gsNum(v), weight: `${gsNum(v, 2)} kg`, cap: `${v} rounds`, range: `${v} m`, w: `${v} cells`, h: `${v} cells` }[key]);
// The nearest he can build today when nothing he can get passes: what it falls short on and what goes on it.
function gsCloseBox(close, line) {
  if (!close?.fails.length) return '';
  const kit = GunPrices.kits(gsUi.db, gsUi.data.offers, gsSwitches(), close.build.n, gsStep()?.gifts || [], close.kit)[0], bill = Gunsmith.bill(close.build, kit, gsPrice);
  const short = close.fails.map(x => (x.key ? `${esc(x.label.replace(' (vertical + horizontal)', '').toLowerCase())} <b>${gsVal(x.key, x.have)}</b>, needs ${x.op === '<=' ? 'at most' : 'at least'} ${gsVal(x.key, x.want)}` : x.mag ? 'no magazine' : `without: ${esc(x.label)}`));
  return `<details class="gs-close"><summary>Closest you can build now (${rub(bill.cost)})</summary><p>It passes everything but this: ${short.join('; ')}.</p>${kit?.gift ? '' : line(kit?.icon, kit?.name || gsItem(close.build.n).name, `${rub(kit?.cost || 0)}`)}${bill.buy.map(n => { const it = gsItem(n), o = GunPrices.pick(gsUi.data.offers[it.id], gsSwitches()); return line(it.icon, it.name, o ? `${rub(o.cost)} <span class="muted">${gsOffer(o)}</span>` : ''); }).join('') || '<p class="muted small">Nothing to buy: it\'s the gun as you get it.</p>'}</details>`;
}
function gsRenderSide() {
  const side = $('#gs-side'), step = gsStep(), sw = gsSwitches(), r = gsUi.result;
  const source = sw.now ? (sw.flea && !gsUi.data.fleaShut && gsUi.data.playerLevel >= gsUi.data.fleaLevel ? 'your traders and the flea' : 'your traders') : 'everyone, at any trader level';
  if (!gsUi.build) {
    const pins = gsPins();
    const why = pins.length ? `I found no build that passes with ${pins.length === 1 ? 'the part' : 'the parts'} you picked.` : r?.why === 'nogun' || r?.why === 'unknownpart' ? "tarkov.dev doesn't have data yet for the gun or a part this quest wants." : r?.why === 'error' ? `The build search failed: ${esc(r.error)}` : 'I found no build that passes, with any part in the game.';
    side.innerHTML = `<div class="gs-verdict bad"><b>No build found</b><p>${why}</p>${pins.length ? '<button type="button" id="gs-reset">Undo my picks</button>' : ''}</div>`;
    return;
  }
  const kit = gsPricedKit(), bill = Gunsmith.bill(gsUi.build, kit, gsPrice), req = gsReq(), c = Gunsmith.check(gsUi.db, gsUi.build, req), t = c.stats;
  const missing = bill.missing, sum = bill.cost - missing * GunPrices.MISSING;
  const need = [...bill.buy.filter(n => gsPrice(n) >= GunPrices.MISSING).map(gsItem), ...(kit && kit.cost >= GunPrices.MISSING ? [kit] : [])];
  const line = (icon, name, how) => `<div class="gs-buy">${icon ? `<img src="${esc(icon)}" alt="" loading="lazy">` : '<span class="gs-noimg"></span>'}<span>${esc(name)}<small>${how}</small></span></div>`;
  let head = '';
  if (step) {
    const pins = gsPins();
    if (!missing) head = `<div class="gs-verdict good"><b>This build passes</b><p>${c.rows.length ? `${pins.length ? 'With your picks on it' : 'The cheapest I found'}, from ${source}.` : ''}</p></div>`;
    else head = `<div class="gs-verdict warn"><b>${r?.proven && !pins.length ? `It can't be built from ${source} yet` : `I found no build from only ${source}`}</b><p>This one passes, and ${missing === 1 ? 'one thing on it is' : `${missing} things on it are`} out of your reach for now: ${need.map(x => `<b>${esc(x.name)}</b>`).join(', ')}.${missing > 1 && r?.fewest && !pins.length ? ' No build passes with fewer.' : ''} Where to get ${missing === 1 ? 'it' : 'them'} is under What to get.</p></div>${gsCloseBox(pins.length ? null : r?.close, line)}`;
    if (!c.ok) head = '<div class="gs-verdict bad"><b>This build doesn\'t pass</b></div>'; // can't happen from the search; said plainly if it ever does
  } else if (c.gaps.length) head = `<div class="gs-verdict warn"><b>Not finished</b><p>It still needs: ${esc(c.gaps.map(g => g.slot.name.toLowerCase()).join(', '))}.</p></div>`;
  const wants = step ? `<h4>What the quest wants</h4><ul class="gs-checks">${c.rows.map(x => `<li class="${x.ok ? 'ok' : 'no'}">${esc(x.label)}${x.key ? `: <b>${gsVal(x.key, x.have)}</b> <span class="muted">(${x.op === '<=' ? 'at most' : 'at least'} ${gsVal(x.key, x.want)})</span>${x.fold ? ' with the stock folded' : ''}` : ''}</li>`).join('')}</ul>
    <p class="muted small">${req.durability ? `The gun also needs at least ${req.durability} durability. ` : ''}${c.rows.some(x => x.fold) ? '<b>Fold the stock before you hand it in.</b> ' : ''}Hand it in unloaded: the weight here is without rounds.${req.unread.length ? ` <span class="gs-cant">The quest also asks for something the app doesn't check: ${esc(req.unread.map(u => ({ accuracy: 'accuracy', muzzleVelocity: 'muzzle velocity' }[u] || u)).join(', '))}.</span>` : ''}</p>` : '';
  const numbers = `<h4>The gun</h4><div class="gs-stats">${[['Ergonomics', gsNum(t.ergo)], ['Vertical recoil', gsNum(t.rv, 0)], ['Horizontal recoil', gsNum(t.rh, 0)], ['Weight', `${gsNum(t.weight, 2)} kg`], ['Magazine', t.cap || '–'], ['Sighting range', `${t.range} m`], ['Size', `${t.w}×${t.h}`]].map(([k, v]) => `<span class="muted">${k}</span><b>${v}</b>`).join('')}</div>`;
  const gunHow = kit?.gift ? `<span class="muted">comes with the quest</span>` : kit?.offer ? `${rub(kit.cost)} <span class="muted">${gsOffer(kit.offer)}</span>` : `<span class="gs-cant">${gsLater(kit?.id)}</span>`;
  const buy = [...bill.buy].sort((a, b) => gsPrice(b) - gsPrice(a)).map(n => { const it = gsItem(n), o = GunPrices.pick(gsUi.data.offers[it.id], sw); return line(it.icon, it.name, o ? `${rub(o.cost)} <span class="muted">${gsOffer(o)}</span>` : `<span class="gs-cant">${gsLater(it.id)}</span>`); }).join('');
  side.innerHTML = `${head}${wants}${numbers}<h4>What to get</h4><div class="gs-total">${rub(Math.max(0, missing ? bill.buy.filter(n => gsPrice(n) < GunPrices.MISSING).reduce((s, n) => s + gsPrice(n), 0) + (kit && kit.cost < GunPrices.MISSING ? kit.cost : 0) : sum))} <small class="muted">${missing ? `without the ${missing === 1 ? 'one' : missing} you can't get now` : 'in all'}</small></div>
    ${line(kit?.icon || gsItem(gsUi.build.n).icon, kit?.name || gsItem(gsUi.build.n).name, gunHow)}${buy}
    ${bill.left.length ? `<p class="muted small">Not used from that gun: ${esc(bill.left.map(n => gsItem(n).short).join(', '))}.</p>` : ''}
    ${bill.buy.some(n => GunPrices.pick(gsUi.data.offers[gsItem(n).id], sw)?.wants) || kit?.offer?.wants ? '<p class="muted small">A barter or craft counts for what its items cost to buy.</p>' : ''}${gsUi.data.error ? `<p class="muted small">${esc(gsUi.data.error)}</p>` : ''}`;
}

// ---- clicks
$('#gs-quest').addEventListener('change', e => {
  gsUi.picked = true; gsUi.kit = '';
  gsUi.choice = e.target.value ? { quest: e.target.value } : { gun: gsUi.build ? gsItem(gsUi.build.n).id : gsStep()?.gun || gsUi.db.items[0].id };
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
