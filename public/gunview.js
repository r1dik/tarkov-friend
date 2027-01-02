'use strict';
// Gunsmith tab, any gun: the gun big in the middle and its parts around it on lines, like the game's Weapon modding screen
// (the user, Dec 29). A click on a part or an empty slot opens what else fits there. The quests keep the list. Where things
// go is worked out in gunview-core.js; the rest of the tab is in gunsmith.js.
const gvUi = { sig: null, W: 0, tiles: [], kit: null };
const GV_KINDS = [['v', 'Vital parts'], ['f', 'Functional mods'], ['g', 'Gear mods']];
const GV_WIDE = 1150, GV_LEAST = 860; // the info drawer fits beside the picture; the narrowest window for the picture

const gvRoom = () => $('.gs').clientWidth;
const gsPictured = () => !!gsUi.build && !gsStep() && gsUi.saved.view !== 'list' && (!gvRoom() || gvRoom() >= GV_LEAST);
const gvKinds = () => ({ v: true, f: true, g: true, ...gsUi.saved.kinds });
const gvInfo = () => gsUi.saved.info ?? gvRoom() >= 1500;

// Small drawings for the kinds of slots, our own.
const GV_ICONS = {
  muzzle: 'M1 6h5v4H1zM7 5h8v6H7z', barrel: 'M1 7h14v2H1z', gas_block: 'M1 9h14v2H1zM5 5h5v4H5z', handguard: 'M1 5h14v6H1zM4 7v2M8 7v2M12 7v2', sight_front: 'M3 13h10M8 13V4M6 4h4', sight_rear: 'M3 13h10M5 13V7a3 3 0 0 1 6 0v6',
  scope: 'M1 6h3v5H1zM4 7h8v3H4zM12 5h3v7h-3z', reciever: 'M1 5h14v5H9v3H5v-3H1z', charge: 'M2 8h9M11 5v6M11 8h3', magazine: 'M5 2h5l1 12H6z', pistol_grip: 'M4 2h6l3 12H8z', stock: 'M1 5h7l7-1v9l-4-3H1z', foregrip: 'M2 3h12M6 3h4v10H6z',
  launcher: 'M1 6h10v5H1zM11 7h4v3h-4z', bipod: 'M8 3 3 14M8 3l5 11M5 3h6', tactical: 'M1 6h9v5H1zM10 5l4-1v9l-4-1z', mount: 'M1 10h14M2 10V7M5 10V7M8 10V7M11 10V7M14 10V7', trigger: 'M3 3h10M8 3c3 4 2 8-2 10',
};
const GV_SHORT = { 'Charging handle': 'Ch. handle', 'Underbarrel launcher': 'Launcher' }; // over a tile; the name by the dot is in full
const gvIcon = t => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${GV_ICONS[t] || GV_ICONS[{ flashlight: 'tactical', stock_axis: 'stock', hammer: 'trigger', catch: 'trigger' }[t]] || 'M4 4h8v8H4z'}"/></svg>`;

const gvKitName = k => k.name.replace(gsItem(k.gun).name, '').trim() || 'Default';
const gvList = (ns, most = 5) => { const all = ns.map(n => gsItem(n).short); return esc(all.length > most ? `${all.slice(0, most).join(', ')} and ${all.length - most} more` : all.join(', ')); };
function gvNote(pic) {
  if (!pic) return 'There is no picture of this gun yet.';
  if (!pic.missing.length && !pic.extra.length) return '';
  return `The picture shows the closest ready-made build, <b>${esc(gvKitName(pic.kit))}</b>, not your exact gun.${pic.missing.length ? ` On your gun but not shown: ${gvList(pic.missing)}.` : ''}${pic.extra.length ? ` Shown but not on your gun: ${gvList(pic.extra)}.` : ''}`;
}

// Where each part comes from, in the order the slots are listed: what's on the gun he starts from is used up first.
function gvFrom(list) {
  const have = [...(gsKit()?.parts || [])];
  return list.map(s => {
    if (s.n === null) return null;
    const i = have.indexOf(s.n), offer = GunPrices.pick(gsUi.data.offers[gsItem(s.n).id], gsSwitches());
    if (i >= 0) { have.splice(i, 1); return { mark: '✓', cls: 'have', text: 'Comes with the gun' }; }
    if (offer) return { mark: gvShort(offer.cost), cls: '', text: `${rub(offer.cost)} ${gsOffer(offer)}` };
    return { mark: '!', cls: 'cant', text: `You can't get it yet.<br>${gsLater(gsItem(s.n).id)}` };
  });
}
const gvShort = v => (v >= 1e6 ? `${gsNum(v / 1e6)}M` : v >= 1000 ? `${gsNum(v / 1000, v >= 1e4 ? 0 : 1)}k` : String(Math.round(v)));

function gsRenderView() {
  const box = $('#gs-build'), wrap = $('.gs'), info = gvInfo();
  wrap.classList.add('view');
  wrap.classList.toggle('noinfo', !info);
  wrap.classList.toggle('stack', gvRoom() < GV_WIDE);
  const W = box.clientWidth;
  if (!W) { gvUi.sig = null; return; } // the tab isn't showing; it's drawn when it is
  const tab = $('#tab-gunsmith'), room = Math.max(480, Math.floor(tab.clientHeight - (wrap.getBoundingClientRect().top - tab.getBoundingClientRect().top + tab.scrollTop) - 16));
  const kinds = gvKinds(), sig = JSON.stringify([W, room, kinds, gsPack(gsUi.build), gsUi.kitNow, gsSwitches(), gsUi.data.stamp, gsUi.data.traderLevels, gsUi.mode]);
  if (gvUi.sig !== sig || !box.querySelector('.gv')) { gvDraw(box, W, room, kinds); gvUi.sig = sig; }
  gvOpen();
}

function gvDraw(box, W, room, kinds) {
  const db = gsUi.db, gun = gsItem(gsUi.build.n), pic = GunView.picture(db, gsUi.build, GUN_POINTS, gsUi.kitNow), pts = pic && GunView.frame(GUN_POINTS[pic.kit.id]);
  const all = GunView.spots(GunView.slots(db, gsUi.build), pts), from = gvFrom(all), seen = [...(pic?.missing || [])];
  all.forEach((s, i) => { s.from = from[i]; const k = s.n === null ? -1 : seen.indexOf(s.n); s.unseen = k >= 0; if (k >= 0) seen.splice(k, 1); s.known = !!pts && s.x !== null; });
  const list = all.filter(s => kinds[s.kind]), L = GunView.layout(list, { W, H: room, aspect: pts?.aspect || 3 });
  const g = L.gun, dots = list.map(s => (s.known ? { x: g.x + s.x * g.w, y: g.y + s.y * g.h } : null));
  GunView.apart(dots.filter(Boolean), 19);
  const T = L.T, words = GunView.names(dots, list.map(s => gsSlotName(s.slot)), L.tiles.map(t => ({ x: t.x, y: t.y - 18, w: T, h: T + 18 })));
  const id = s => s.path.join('.');
  // From the dot to the tile's nearest side: straight into the side of one beside the gun, the top or foot of one above or below it.
  const line = (d, t) => {
    const dx = Math.max(t.x - d.x, d.x - t.x - T, 0), dy = Math.max(t.y - 18 - d.y, d.y - t.y - T, 0);
    if (dx > dy && (!dy || dx > T)) return [d.x < t.x ? t.x : t.x + T, Math.min(Math.max(d.y, t.y + T * .3), t.y + T * .7)];
    return [Math.min(Math.max(d.x, t.x + T * .3), t.x + T * .7), d.y > t.y ? t.y + T : t.y - 18];
  };
  const svg = list.map((s, i) => {
    const d = dots[i], t = L.tiles[i];
    if (!d) return '';
    const [x, y] = line(d, t), r = v => v.toFixed(1), c = `gv-dot${s.soft ? ' soft' : ''}${s.n === null ? ' none' : ''}`;
    return `<g class="gv-link${s.n === null ? ' none' : ''}${s.unseen ? ' unseen' : ''}" data-path="${id(s)}"><line x1="${r(x)}" y1="${r(y)}" x2="${r(d.x)}" y2="${r(d.y)}"/>${s.soft ? `<rect class="${c}" x="${r(d.x - 5.5)}" y="${r(d.y - 5.5)}" width="11" height="11"/>` : `<circle class="${c}" cx="${r(d.x)}" cy="${r(d.y)}" r="6.5"/><circle class="gv-ring" cx="${r(d.x)}" cy="${r(d.y)}" r="9"/>`}</g>`;
  }).join('');
  const tile = (s, i) => {
    const t = L.tiles[i], it = s.n === null ? null : gsItem(s.n), name = gsSlotName(s.slot);
    return `<button type="button" class="gv-tile k-${s.kind}${it ? '' : ' none'}${s.req && !it ? ' need' : ''}" data-path="${id(s)}" style="left:${Math.round(t.x)}px;top:${Math.round(t.y)}px;width:${T}px;height:${T}px" aria-label="${esc(name)}: ${it ? esc(it.name) : 'empty'}">
      <span class="gv-slot">${gvIcon(s.type)}<span>${esc(GV_SHORT[name] || name)}</span></span>${it ? `<span class="gv-short">${esc(it.short)}</span>${it.icon ? `<img src="${esc(GunView.mid(it.icon) || it.icon)}" data-small="${esc(it.icon)}" alt="" draggable="false">` : ''}<i class="gv-kind">${gvIcon(s.type)}</i><em class="${s.from.cls}">${s.from.mark}</em>` : `<span class="gv-short">${s.req ? 'Required' : 'Empty'}</span>`}</button>`;
  };
  // The picture has a margin around the gun; the gun itself fills the frame.
  const img = pic && (() => { const f = pts?.box || [0, 0, 1, 1], w = g.w / (f[2] - f[0]), h = g.h / (f[3] - f[1]); return `<img class="gv-gun" src="${esc(GunView.big(pic.kit.icon))}" data-small="${esc(pic.kit.icon)}" alt="${esc(gun.name)}, ${esc(gvKitName(pic.kit))}" draggable="false" style="left:${(g.x - f[0] * w).toFixed(1)}px;top:${(g.y - f[1] * h).toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px">`; })();
  const hiddenNow = all.length - list.length;
  box.innerHTML = `<div class="gv" style="height:${Math.ceil(L.H)}px">
    <div class="gv-head"><h3>Weapon modding</h3><div>${esc(gun.name)}${gun.caliber ? ` <span class="muted">${esc(gun.caliber)}</span>` : ''}</div>
      <div class="gv-kinds">${GV_KINDS.map(([k, n]) => `<label class="check"><input type="checkbox" data-kind="${k}"${kinds[k] ? ' checked' : ''}> ${n}</label>`).join('')}</div></div>
    <button type="button" id="gv-info" class="gv-info" title="Show or hide the stats and shopping list" aria-expanded="${gvInfo()}"><span>Info</span></button>
    <div class="gv-tools"><button type="button" id="gs-reset">Reset gun</button><button type="button" id="gv-list">List view</button></div>
    ${img || ''}<svg class="gv-lines" width="${W}" height="${Math.ceil(L.H)}">${svg}</svg>
    ${words.map((w, i) => (w ? `<span class="gv-word" style="left:${Math.round(w.x)}px;top:${Math.round(w.y)}px;width:${w.w}px">${esc(gsSlotName(list[i].slot))}</span>` : '')).join('')}
    ${list.map(tile).join('')}
    <p class="gv-note">${gvNote(pic)}${pic && !pts ? " This gun's parts can't be pointed out on the picture yet." : ''}${hiddenNow ? ` ${hiddenNow} ${hiddenNow === 1 ? 'slot is' : 'slots are'} hidden. Tick the boxes at the top to show ${hiddenNow === 1 ? 'it' : 'them'}.` : ''}</p>
    <div class="gv-tip" hidden></div></div>`;
  for (const i of box.querySelectorAll('img[data-small]')) i.onerror = () => { i.onerror = () => { i.style.visibility = 'hidden'; }; i.src = i.dataset.small; };
  Object.assign(gvUi, { W, H: L.H, T, tiles: list.map((s, i) => ({ id: id(s), s, ...L.tiles[i] })), kit: pic?.kit.id || null });
}

// The parts that fit the open slot, in a panel beside its tile.
function gvOpen() {
  const gv = $('#gs-build .gv');
  gv.querySelector('#gs-picker')?.remove();
  for (const e of gv.querySelectorAll('.open')) e.classList.remove('open');
  gvTip(null);
  if (gsUi.open === null) return;
  const t = gvUi.tiles.find(x => x.id === gsUi.open);
  if (!t) { gsUi.open = null; return; }
  for (const e of gv.querySelectorAll(`[data-path="${t.id}"]`)) e.classList.add('open');
  const w = Math.min(540, gvUi.W - 24), h = Math.min(580, gvUi.H - 20), right = t.x + gvUi.T / 2 < gvUi.W / 2;
  const x = Math.min(Math.max(10, right ? t.x + gvUi.T + 14 : t.x - w - 14), gvUi.W - w - 10), p = document.createElement('div');
  p.id = 'gs-picker'; p.className = 'gs-picker';
  p.style.cssText = `left:${x}px;top:${Math.min(Math.max(10, t.y - 30), gvUi.H - h - 10)}px;width:${w}px;max-height:${h}px`;
  gv.append(p);
  gsRenderPicker();
}

function gvTip(path) {
  const tip = $('#gs-build .gv-tip'), t = path !== null && gvUi.tiles.find(x => x.id === path);
  if (!tip) return;
  if (!t || gsUi.open !== null) { tip.hidden = true; return; }
  const s = t.s, it = s.n === null ? null : gsItem(s.n), on = s.up ? ` on the ${esc(gsItem(s.up.n).short)}` : '';
  tip.innerHTML = it ? `<small>${esc(gsSlotName(s.slot))}${on}</small><b>${esc(it.name)}</b>${gsEffect(it) ? `<span>${gsEffect(it)}</span>` : ''}<span class="${s.from.cls === 'cant' ? 'gs-cant' : 'muted'}">${s.from.text}</span>${s.unseen ? '<span class="muted">Not shown in the picture</span>' : ''}` : `<small>${esc(gsSlotName(s.slot))}${on}</small><b>${s.req ? 'Empty, but the gun needs one' : 'Empty'}</b><span class="muted">Click to see what fits</span>`;
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.min(Math.max(8, t.x + gvUi.T / 2 - w / 2), gvUi.W - w - 8)}px`;
  tip.style.top = `${t.y + gvUi.T + 8 + h < gvUi.H ? t.y + gvUi.T + 8 : t.y - h - 26}px`;
}
const gvPathOf = e => e.target.closest?.('.gv-tile, .gv-link')?.dataset.path ?? null;
let gvOver = null;
function gvHover(path) {
  if (path === gvOver) return;
  gvOver = path;
  for (const e of document.querySelectorAll('#gs-build .gv .on')) e.classList.remove('on');
  if (path !== null) for (const e of document.querySelectorAll(`#gs-build .gv [data-path="${path}"]`)) e.classList.add('on');
  gvTip(path);
}
$('#gs-build').addEventListener('pointerover', e => { if ($('#gs-build .gv')) gvHover(gvPathOf(e)); });
$('#gs-build').addEventListener('pointerleave', () => gvHover(null));
$('#gs-build').addEventListener('focusin', e => { if (e.target.classList.contains('gv-tile')) gvHover(e.target.dataset.path); });
$('#gs-build').addEventListener('click', e => {
  if (e.target.closest('#gv-list, #gv-picture')) { gsUi.saved.view = e.target.closest('#gv-list') ? 'list' : 'picture'; gsUi.open = null; gsSave(); gsRender(); return; }
  if (e.target.closest('#gv-info')) { gsUi.saved.info = !gvInfo(); gsSave(); gsRender(); return; }
  const dot = e.target.closest('.gv-link'); // tiles are buttons, which the tab's own clicks take care of
  if (dot) gsOpen(dot.dataset.path);
  else if (gsUi.open !== null && e.target.closest('.gv') && !e.target.closest('.gs-picker, button, label')) gsOpen(gsUi.open); // a click beside the panel closes it
});
$('#gs-build').addEventListener('change', e => {
  if (!e.target.dataset.kind) return;
  gsUi.saved.kinds = { ...gvKinds(), [e.target.dataset.kind]: e.target.checked };
  gsUi.open = null; gsSave(); gsRender();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && gsShowing() && gsUi.open !== null && $('#gs-build .gv')) gsOpen(gsUi.open); });
// Laid out again when the window changes size, and when the tab comes into view.
let gvWas = 0, gvLater = null;
new ResizeObserver(() => {
  const now = `${gvRoom()}x${innerHeight}`;
  if (now === gvWas || !gvRoom()) return;
  gvWas = now; clearTimeout(gvLater);
  gvLater = setTimeout(() => { if (gsUi.db && gsUi.build && !gsStep()) gsRenderBuild(); }, 80);
}).observe($('#tab-gunsmith'));
