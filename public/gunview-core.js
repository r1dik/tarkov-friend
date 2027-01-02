'use strict';
// Gunsmith's picture of a gun, laid out like the game's Weapon modding screen: which picture comes closest to a build,
// where each slot is on it, and where the tiles around it go. Shared by the page and the tests; the page's part is in gunview.js.
// The spots on the guns are in gunpoints.js.
const GunView = (() => {
  const G = typeof Gunsmith === 'object' ? Gunsmith : require('./gunsmith-core');
  const type = key => String(key || '').replace(/^mod_/, '').replace(/_?\d+$/, '').replace(/_akms$/, '').replace(/^pistolgrip$/, 'pistol_grip');

  // ---- the picture
  // tarkov.dev has a big picture of every gun as it's sold and of every ready-made build, never of one put together by hand.
  const big = link => (/-(grid-image|icon)\.webp$/.test(link || '') ? link.replace(/-(grid-image|icon)\.webp$/, '-8x.webp') : null);
  const mid = link => (/-icon\.webp$/.test(link || '') ? link.replace(/-icon\.webp$/, '-512.webp') : null);
  const HEAVY = { v: 2, g: 1.5, f: 1.2 }; // how much of the gun's looks a part makes up: handguards and barrels, stocks and magazines, the rest
  // The ready-made build that looks most like this one: { kit, missing: parts of his that aren't in it, extra: parts in it he doesn't have }.
  function picture(db, build, points, prefer = null) {
    const mine = G.walk(build).slice(1).map(p => p.n), heavy = n => HEAVY[db.items[n].kind] || 1;
    let best = null;
    for (const kit of db.kits) {
      if (kit.gun !== build.n || !big(kit.icon)) continue;
      const left = [...mine], extra = [];
      for (const n of kit.parts) { const i = left.indexOf(n); if (i >= 0) left.splice(i, 1); else extra.push(n); }
      // Something on the picture that isn't on the gun is worse than something left out.
      const off = left.reduce((s, n) => s + heavy(n), 0) + extra.reduce((s, n) => s + heavy(n) * 1.25, 0)
        + (points[kit.id] ? 0 : 1000) + (kit.id === prefer ? -.02 : 0) + (kit.game ? 0 : .5) + (kit.std ? -.01 : 0);
      if (!best || off < best.off) best = { kit, off, missing: left, extra };
    }
    return best;
  }

  // ---- the slots
  // Every slot of a build, filled or empty: { path, slot, type, n (null when empty), kind, up: the slot it hangs on, req }.
  function slots(db, build) {
    const out = [];
    const visit = (node, path, up) => db.items[node.n].slots.forEach((slot, k) => {
      const kid = node.kids[k], list = db.lists[slot.list];
      if (!kid && !list.length) return;
      const s = { path: [...path, k], slot, type: type(slot.key), n: kid ? kid.n : null, kind: db.items[kid ? kid.n : list[0]].kind || 'g', up, req: !!slot.req };
      out.push(s);
      if (kid) visit(kid, s.path, s);
    });
    visit(build, [], null);
    return out;
  }

  // ---- where a slot is
  const SOFT = new Set(['magazine', 'mount', 'scope', 'sight_front', 'sight_rear', 'tactical', 'flashlight', 'foregrip', 'launcher', 'bipod', 'equipment', 'nvg']);
  const OWN = { barrel: 'br', gas_block: 'gb', sight_front: 'fs', sight_rear: 'rs', reciever: 'rc', charge: 'ch', magazine: 'mg', pistol_grip: 'pg', stock: 'st', stock_axis: 'st', trigger: 'tr', hammer: 'hm', catch: 'ct', bipod: 'bp', muzzle: 'mz' };
  // Roughly where things are on any gun, only to order the tiles of a gun whose spots aren't known.
  const ROUGH = { mz: [.03, .4], br: [.14, .4], gb: [.2, .36], fs: [.12, .25], hg: [.22, .34, .42, .5], rs: [.6, .25], sc: [.5, .28], rc: [.55, .4], ch: [.62, .36], mg: [.5, .7], pg: [.65, .7], st: [.85, .5], tc: [.25, .5], mt: [.45, .3], fg: [.3, .6] };

  // The spots of one picture (gunpoints.js, in thousandths of it) as parts of the gun itself: { ...spots, box, aspect }, or null.
  function frame(raw) {
    if (!raw) return null;
    const [l, t, r, b] = raw.b, out = { box: raw.b.map(v => v / 1000), aspect: raw.a / 1000 * (r - l) / (b - t) };
    for (const [k, v] of Object.entries(raw)) if (k !== 'a' && k !== 'b') out[k] = v.map((x, i) => Math.min(1, Math.max(0, i % 2 ? (x - t) / (b - t) : (x - l) / (r - l))));
    return out;
  }

  // Puts x, y (0 to 1 of the gun) on every slot; none when the gun's spots don't say. pts: from frame().
  function spots(list, pts) {
    const p = pts || ROUGH, hg = p.hg, at = k => (p[k] ? [p[k][0], p[k][1]] : null), on = (fx, fy) => (hg ? [hg[0] + (hg[2] - hg[0]) * fx, hg[1] + (hg[3] - hg[1]) * fy] : null);
    const kin = new Map();
    for (const s of list) { const k = `${s.up ? s.up.path.join('.') : ''}|${s.type}`; if (!kin.has(k)) kin.set(k, []); kin.get(k).push(s); }
    const deep = (s, t) => { let n = 0; for (let u = s.up; u; u = u.up) if (u.type === t) n++; return n; };
    const chain = s => { let n = 1; for (const c of list) if (c.up === s && c.type === s.type) n = Math.max(n, 1 + chain(c)); return n; };
    const under = (s, t) => { for (let u = s.up; u; u = u.up) if (u.type === t) return u; return null; };
    for (const s of list) {
      const same = kin.get(`${s.up ? s.up.path.join('.') : ''}|${s.type}`), i = same.indexOf(s), n = same.length, up = s.up;
      const row = (n === 1 ? .5 : .12 + .76 * i / (n - 1));
      let q = null;
      const small = up && ['mount', 'scope', 'sight_front', 'sight_rear', 'tactical', 'flashlight', 'foregrip', 'launcher', 'magazine', 'charge', 'bipod', 'equipment'].includes(up.type);
      if (s.type === 'muzzle') {
        // What goes on the barrel sits behind what goes on that: a mount for a silencer, then the silencer.
        const a = at('mz'), b = at('br'), d = deep(s, 'muzzle'), all = d + chain(s);
        q = a && b ? [a[0] + (b[0] - a[0]) * .55 * (all - 1 - d) / all, a[1] + (b[1] - a[1]) * .55 * (all - 1 - d) / all] : a;
      } else if (small && !OWN[s.type]) {
        // A sight on a mount, a light on a sight: beside what it hangs on.
        q = up.x === null ? null : [up.x + (n === 1 ? .012 : .03 * (i - (n - 1) / 2)), up.y + (s.type === 'scope' ? -.03 : .02)];
      } else if (small && s.type === up.type) q = up.x === null ? null : [up.x + .02, up.y];
      else if (s.type === 'handguard') { const d = deep(s, 'handguard'), c = d + chain(s); q = c > 1 ? on(.5, (d + .5) / c) : on(.5, .5); if (n > 1) q = on(row, .5); }
      else if (s.type === 'mount' && !up) q = at(['mt', 'm2', 'm3', 'm4'][i]) || (i ? null : at('sc'));
      else if (s.type === 'tactical' || s.type === 'flashlight') q = (hg && (!up || up.type !== 'barrel') && !p.tc) || (up && hg) ? on(row, n > 1 && i % 2 ? .8 : .5) : at('tc') || at('br');
      else if (s.type === 'mount' && ['handguard', 'gas_block', 'barrel'].includes(up.type)) q = up.type === 'barrel' ? at('br') && [at('br')[0] + .03 * i, at('br')[1]] : on(row, [.05, .95, .5][i % 3]) || at('gb');
      else if (s.type === 'mount' && up.type === 'reciever') q = i ? on(row, .95) || at('mt') : at('sc') || at('mt');
      else if (s.type === 'scope') q = at('sc') || at('mt') || at('rs');
      else if (s.type === 'foregrip') q = at('fg') || (under(s, 'handguard') || !up ? on(.35, 1) : up && up.x !== null ? [up.x, up.y] : on(.35, 1));
      else if (s.type === 'launcher') q = on(.45, 1);
      else if (s.type === 'bipod') q = at('bp') || on(.1, 1);
      else if (s.type === 'sight_front') q = up && ['muzzle', 'barrel', 'gas_block'].includes(up.type) || !up ? at('fs') || on(.06, 0) : at('fs') || on(.06, 0);
      else if (s.type === 'gas_block') q = at('gb') || on(0, .2) || at('br');
      else if (s.type === 'charge') q = i && p.c2 ? at('c2') : at('ch') || at('rc');
      else if (OWN[s.type]) q = at(OWN[s.type]);
      else if (up && up.x !== null) q = [up.x + .015 * (i + 1 - n / 2), up.y];
      if (!q && up && up.x != null && !OWN[s.type]) q = [up.x + .02, up.y];
      if (!q && s.type === 'stock' && up) q = null;
      s.x = q ? q[0] : null; s.y = q ? q[1] : null; s.soft = SOFT.has(s.type);
    }
    return list;
  }

  // Moves dots that would lie on each other a little apart, in pixels. dots: [{ x, y }].
  function apart(dots, gap) {
    for (let round = 0; round < 40; round++) {
      let moved = false;
      for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
        const a = dots[i], b = dots[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        // Sideways more than up or down, since guns are long and flat.
        const ux = d ? dx / d : 1, uy = d ? dy / d * .5 : 0, push = (gap - d) / 2 + .1;
        a.x -= ux * push; a.y -= uy * push; b.x += ux * push; b.y += uy * push; moved = true;
      }
      if (!moved) break;
    }
    return dots;
  }

  // ---- where the tiles go
  // Places on a line for things that want to be at `want`, in order, at least `step` apart, between lo and hi.
  function spread(want, step, lo, hi) {
    const blocks = [];
    want.forEach((w, i) => {
      blocks.push({ sum: w - i * step, n: 1 });
      while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).n > blocks.at(-1).sum / blocks.at(-1).n) { const b = blocks.pop(), a = blocks.at(-1); a.sum += b.sum; a.n += b.n; }
    });
    const room = hi - lo - (want.length - 1) * step, out = [];
    for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(Math.min(Math.max(b.sum / b.n, lo), lo + Math.max(0, room)) + out.length * step);
    return out;
  }

  const LEFT = new Set(['muzzle', 'barrel']), RIGHT = new Set(['stock', 'stock_axis']);
  const TOP = new Set(['sight_front', 'sight_rear', 'scope', 'gas_block', 'charge', 'hammer']), LOW = new Set(['magazine', 'pistol_grip', 'foregrip', 'launcher', 'bipod', 'trigger', 'catch', 'camora']);
  function side(s) {
    for (let u = s; u; u = u.up) { if (u.type === 'stock' || u.type === 'stock_axis') return 'right'; if (u.type === 'muzzle') return 'left'; }
    if (LEFT.has(s.type)) return 'left';
    if (RIGHT.has(s.type)) return 'right';
    if (TOP.has(s.type)) return 'top';
    if (LOW.has(s.type)) return 'low';
    return null; // either: by where it is on the gun, and what's fuller
  }

  // tiles: the slots with x, y; W, H: the room there is; aspect: the gun's width over its height; head: what the title takes.
  // Gives { H, T: a tile's size, gun: { x, y, w, h }, tiles: [{ x, y }] in the order they came }. H grows when the gun would get too small.
  function layout(tiles, { W, H, aspect, head = 110 }) {
    const T = Math.round(Math.min(96, Math.max(60, W / 23))), cw = T + 14, ch = T + 24, gap = 26, mid = W / 2;
    const by = { left: [], right: [], top: [], low: [] }, free = [], axis = tiles.find(t => t.type === 'reciever' && t.y !== null)?.y ?? .4;
    const where = t => t.x ?? (ROUGH[OWN[t.type]] || ROUGH.mt)[0];
    for (const t of tiles) { const s = side(t); if (s) by[s].push(t); else free.push(t); }
    // The room in the sides comes before the rows: what doesn't fit goes above and below.
    const most = Math.max(2, Math.floor((H - head - 2 * ch - 2 * gap) / ch));
    const cols = W > 1250 ? 2 : 1;
    for (const k of ['left', 'right']) while (by[k].length > most * cols) free.push(by[k].pop());
    // Handguards stand under the barrel at the side, like in the game, while there's room.
    for (const t of [...free]) if (t.type === 'handguard' && by.left.length < Math.min(most, 5)) { by.left.push(t); free.splice(free.indexOf(t), 1); }
    for (const t of free.sort((a, b) => (a.y ?? axis) - (b.y ?? axis))) {
      const up = (t.y ?? axis) <= axis;
      by[by.top.length > by.low.length + 3 ? 'low' : by.low.length > by.top.length + 3 ? 'top' : up ? 'top' : 'low'].push(t);
    }
    const cap = Math.max(3, Math.floor(Math.min(W - 24, Math.max(W * .82, 700)) / cw));
    const rows = { top: Math.ceil(by.top.length / cap), low: Math.ceil(by.low.length / cap) };
    const wide = k => (by[k].length ? Math.ceil(by[k].length / most) * cw + 46 : 20), edge = Math.max(wide('left'), wide('right'));
    const foot = 26, most_w = Math.min(W * .74, W - 2 * edge), room = h => h - head - foot - (rows.top + rows.low) * ch - (rows.top ? gap : 0) - (rows.low ? gap : 0);
    // Never smaller than this: the page scrolls instead.
    const least = Math.min(most_w, Math.max(W * .42, 420)) / aspect, tall = Math.max(...['left', 'right'].map(k => Math.min(by[k].length, most))) * ch;
    H = Math.max(H, H + Math.max(least, tall) - room(H));
    const free_h = room(H), w = Math.min(most_w, free_h * aspect), h = w / aspect;
    const gun = { x: mid - w / 2, y: head + rows.top * ch + (rows.top ? gap : 0) + (free_h - h) / 2, w, h };
    // Room to spare brings the rows closer to the gun, and their ends closer still, like the game does; the sides keep what they need.
    const spare = Math.max(0, (free_h - Math.max(h, tall)) / 2), near = spare * .75, bend = Math.min(spare - near + 4, ch * .4);
    const pos = new Map(), px = t => gun.x + where(t) * w;
    for (const k of ['top', 'low']) {
      const n = rows[k], list = by[k].sort((a, b) => where(a) - where(b));
      for (let r = 0; r < n; r++) {
        const row = list.filter((_, i) => i % n === r), y = k === 'top' ? head + 18 + (n - 1 - r) * ch + near : H - foot - n * ch + 18 + r * ch - near;
        // Fanned out a little wider than the gun.
        spread(row.map(t => mid + (px(t) - mid) * 1.18 - T / 2), cw, 12, W - 12 - T).forEach((x, i) => {
          const u = Math.min(1, Math.abs(x + T / 2 - mid) / (W / 2));
          pos.set(row[i], { x, y: y + (k === 'top' ? 1 : -1) * bend * u * u });
        });
      }
    }
    for (const k of ['left', 'right']) {
      const list = by[k], per = Math.max(1, Math.ceil(list.length / Math.ceil(list.length / most || 1)));
      // Nearest the gun first; in each column by height on the gun.
      for (let c = 0; c * per < list.length; c++) {
        const col = list.slice(c * per, (c + 1) * per).sort((a, b) => (a.y ?? .5) - (b.y ?? .5) || (b.x ?? 0) - (a.x ?? 0));
        const lo = head + 18 + (rows.top ? rows.top * ch + near + bend : 0), hi = H - foot - T - 6 - (rows.low ? rows.low * ch + near + bend : 0);
        spread(col.map(t => gun.y + (t.y ?? .5) * h - T / 2), ch, lo, Math.max(lo, hi)).forEach((y, i) => pos.set(col[i], { x: k === 'left' ? gun.x - 34 - T - c * cw : gun.x + w + 34 + c * cw, y }));
      }
    }
    return { H, T, gun, tiles: tiles.map(t => pos.get(t)) };
  }

  // A name beside each dot where there's room for it: [{ x, y, w } | null]. Boxes in `taken` stay clear.
  function names(dots, texts, taken = [], size = 11) {
    const boxes = [...taken, ...dots.filter(Boolean).map(d => ({ x: d.x - 8, y: d.y - 8, w: 16, h: 16, dot: d }))], h = size + 5;
    return dots.map((d, i) => {
      if (!d || !texts[i]) return null;
      const w = Math.round(texts[i].length * size * .76 + 9);
      for (const [x, y] of [[d.x + 11, d.y - h / 2], [d.x - 11 - w, d.y - h / 2], [d.x - w / 2, d.y - 11 - h], [d.x - w / 2, d.y + 11]]) {
        if (boxes.some(b => b.dot !== d && x < b.x + b.w + 2 && x + w > b.x - 2 && y < b.y + b.h + 1 && y + h > b.y - 1)) continue;
        boxes.push({ x, y, w, h });
        return { x, y, w };
      }
      return null;
    });
  }

  return { type, big, mid, picture, slots, frame, spots, apart, spread, side, layout, names };
})();
if (typeof module === 'object') module.exports = GunView;
