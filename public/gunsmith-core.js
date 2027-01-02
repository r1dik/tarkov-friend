'use strict';
// Gunsmith: a gun's stats worked out from its parts, whether a quest would take it, and finding the cheapest build
// that passes. Shared by the page, its worker (gunsmith-worker.js) and the tests.
// db: { items, lists, kits } from lib/gunsmith.js. A build is a tree: { n: place in db.items, kids: { slot number: build } }.
const Gunsmith = (() => {
  // Every part of a build, the gun first: [{ n, node, parent, slot }].
  function walk(node, out = [], parent = null, slot = null) {
    out.push({ n: node.n, node, parent, slot });
    for (const k of Object.keys(node.kids || {})) walk(node.kids[k], out, node, Number(k));
    return out;
  }
  const copy = node => ({ n: node.n, kids: Object.fromEntries(Object.entries(node.kids || {}).map(([k, v]) => [k, copy(v)])) });

  function stats(db, build) {
    const parts = walk(build), gun = db.items[build.n];
    let ergo = 0, recoil = 0, weight = 0, acc = 0, range = gun.range || 0, cap = 0, coi = gun.coi || 0;
    const most = [0, 0, 0, 0], sum = [0, 0, 0, 0];
    let right = 0, folds = false; // how far the stock side sticks out once a stock that folds is folded
    for (const { n } of parts) {
      const it = db.items[n];
      ergo += it.ergo; weight += it.weight;
      if (it.gun) continue;
      recoil += it.recoil; acc += it.acc || 0; coi += it.coi || 0;
      if (it.range > range) range = it.range;
      if (it.cap > cap) cap = it.cap;
      if (it.folds) folds = true; else if (it.size && !it.forced && it.size[1] > right) right = it.size[1];
      if (it.size) for (let d = 0; d < 4; d++) { if (it.forced) sum[d] += it.size[d]; else if (it.size[d] > most[d]) most[d] = it.size[d]; }
    }
    const k = Math.max(0, 1 + recoil), r = x => Math.round(x * 1e4) / 1e4;
    return { ergo: r(ergo), rv: r(gun.rv * k), rh: r(gun.rh * k), recoil: r((gun.rv + gun.rh) * k), weight: r(weight), range, cap,
      w: gun.w + most[0] + most[1] + sum[0] + sum[1], folded: gun.w + most[0] + (folds ? right : most[1]) + sum[0] + sum[1], h: gun.h + most[2] + most[3] + sum[2] + sum[3], coi, acc };
  }

  // A build from a flat list of parts (how presets come): each part goes in the first open slot that takes it.
  function fromParts(db, gun, parts) {
    const root = { n: gun, kids: {} }, left = [...parts];
    let moved = true;
    while (moved && left.length) {
      moved = false;
      for (const { node } of walk(root)) {
        db.items[node.n].slots.forEach((s, k) => {
          if (node.kids[k]) return;
          const i = left.findIndex(n => db.lists[s.list].includes(n));
          if (i < 0) return;
          node.kids[k] = { n: left.splice(i, 1)[0], kids: {} };
          moved = true;
        });
      }
    }
    return { build: root, left };
  }

  // Parts of a build the game won't have together: [{ a, b }] (b's node), or { a, b, slot } where a closes b's slot.
  function clashes(db, build) {
    const parts = walk(build), out = [];
    for (const x of parts) {
      const it = db.items[x.n];
      if (it.not) for (const y of parts) if (y !== x && it.not.includes(y.n)) out.push({ a: x, b: y });
      if (it.notSlots) for (const y of parts) if (y.parent && it.notSlots.includes(db.items[y.parent.n].slots[y.slot].id)) out.push({ a: x, b: y, slot: db.items[y.parent.n].slots[y.slot].id });
      if (it.notCats) for (const y of parts) if (y !== x && db.items[y.n].cats.some(c => it.notCats.includes(c))) out.push({ a: x, b: y });
    }
    return out;
  }
  // Slots that have to be filled for the gun to work, and aren't.
  function gaps(db, build) {
    return walk(build).flatMap(p => db.items[p.n].slots.map((s, k) => ({ node: p.node, k, slot: s })).filter(g => g.slot.req && !g.node.kids[g.k]));
  }

  // How a quest's numbers read against a build: [{ key, label, want, have, ok }].
  const RULES = [
    ['ergo', 'ergonomics', 'Ergonomics', ''], ['recoil', 'recoil', 'Recoil (vertical + horizontal)', ''], ['weight', 'weight', 'Weight', ' kg'],
    ['cap', 'magazineCapacity', 'Magazine', ' rounds'], ['range', 'effectiveDistance', 'Sighting range', ' m'], ['w', 'width', 'Width', ' cells'], ['h', 'height', 'Height', ' cells'],
  ];
  // A quest step as rules the solver reads. "At least 0" is tarkov.dev's way of saying it doesn't matter.
  function questRules(db, step) {
    const at = new Map(db.items.map((i, n) => [i.id, n]));
    const rules = [];
    for (const [key, attr, label, unit] of RULES) {
      const a = step.attrs?.[attr];
      if (!a || !Number.isFinite(Number(a.value)) || (Number(a.value) === 0 && a.compareMethod !== '<=' && a.compareMethod !== '<')) continue;
      rules.push({ key, label, unit, op: /^</.test(a.compareMethod) ? '<=' : '>=', value: Number(a.value) });
    }
    // Not something the quests spell out: a gun that takes a magazine gets one, so nothing hangs on whether the trader minds.
    const gun = at.get(step.gun), mag = !!db.items[gun]?.slots.some(x => x.key === 'mod_magazine');
    return { gun, mag, rules, parts: [...new Set((step.parts || []).map(id => at.get(id)))], cats: step.cats || [], durability: Number(step.attrs?.durability?.value) || 0,
      unread: [...['accuracy', 'muzzleVelocity'].filter(k => Number(step.attrs?.[k]?.value) > 0), ...(step.oneOf ? ['one part out of a list'] : [])] };
  }
  const passes = (r, v) => (r.op === '<=' ? v <= r.value + 1e-6 : v >= r.value - 1e-6);

  // Everything a quest asks for, checked: { ok, rows: [{ label, want, have, ok }], clashes, gaps }.
  function check(db, build, req) {
    const s = stats(db, build), has = walk(build).slice(1).map(p => p.n);
    const rows = (req?.rules || []).map(r => {
      // Too wide with its stock out: handed in with the stock folded, if it folds.
      const fold = r.key === 'w' && !passes(r, s.w) && s.folded < s.w && r.op === '<=', have = fold ? s.folded : s[r.key];
      return { key: r.key, label: r.label, unit: r.unit, op: r.op, want: r.value, have, ok: passes(r, have), ...(fold ? { fold } : {}) };
    });
    for (const n of req?.parts || []) rows.push({ part: n, label: n === undefined ? 'A part tarkov.dev has no data for' : db.items[n].name, ok: has.includes(n) });
    for (const c of req?.cats || []) rows.push({ cat: c.id, label: `Any ${c.name}`, ok: has.some(n => db.items[n].cats.includes(c.id)) });
    if (req?.mag && !s.cap) rows.push({ mag: true, label: 'A magazine', ok: false });
    const cl = clashes(db, build), gp = gaps(db, build);
    return { ok: rows.every(r => r.ok) && !cl.length && !gp.length, rows, clashes: cl, gaps: gp, stats: s };
  }

  // ---- finding a build ----
  // Works down from the parts: for every part, the best way to fill its slots, once per set of things the quest asks
  // for that it brings along (bits). "Best" is price, plus a charge for each point of ergonomics, recoil or weight that's
  // short, raised until the quest's numbers are met. Parts that clash are tried without the one, then without the other.
  const MISSING = 1e7; // a part he can't get now costs this much more, so a build uses as few of those as it can

  function solve(db, req, opts = {}) {
    const { price, kits = [{ parts: [], cost: 0 }], pins = [], maxTries = 60 } = opts;
    const gun = req.gun, base = db.items[gun];
    if (!base) return { build: null, why: 'nogun' };
    const must = [...new Set([...(req.parts || []), ...pins])];
    if (must.some(n => n === undefined)) return { build: null, why: 'unknownpart' };
    const rule = (k, op) => (req.rules || []).find(r => r.key === k && r.op === op)?.value;
    const E = rule('ergo', '>='), R = rule('recoil', '<='), W = rule('weight', '<='), range = rule('range', '>='), capMin = rule('cap', '>=') || (req.mag ? 1 : undefined), capMax = rule('cap', '<=');
    const maxW = rule('w', '<='), maxH = rule('h', '<=');
    const bits = [...must.map(n => ({ n })), ...(req.cats || []).map(c => ({ cat: c.id }))];
    if (range > (base.range || 0)) bits.push({ range });
    if (capMin > 0) bits.push({ cap: capMin });
    const full = (1 << bits.length) - 1;
    const bitOf = it => bits.reduce((m, b, i) => m | ((b.cat ? it.cats.includes(b.cat) : b.range ? it.range >= b.range : b.cap ? it.cap >= b.cap : db.items[b.n] === it) ? 1 << i : 0), 0);
    const mask = db.items.map(it => (it.gun ? 0 : bitOf(it)));
    const kr = base.rv + base.rh;

    // Size limits: how much each side may stick out, tried in every split.
    const sides = [];
    const spare = (most, own) => (most === undefined ? [[9, 9]] : Array.from({ length: Math.max(0, most - own) + 1 }, (_, i) => [i, Math.max(0, most - own) - i]));
    for (const [l, r] of spare(maxW, base.w)) for (const [u, d] of spare(maxH, base.h)) sides.push([l, r, u, d]);

    // The best build for these charges, ignoring clashes. banned: parts to leave out; closed: slot ids to leave empty.
    function best(charge, cost, lim, banned, closed) {
      const memo = new Map(), listMemo = new Map();
      const fine = n => {
        const it = db.items[n];
        if (banned.has(n) || cost(n) === Infinity) return false;
        if (it.size && it.size.some((s, i) => s > lim[i] && !(i === 1 && it.folds))) return false; // a stock that folds is handed in folded
        if (it.cap && ((capMax !== undefined && it.cap > capMax) || (capMin && it.cap < capMin && !must.includes(n)))) return false;
        return true;
      };
      const prune = list => {
        list.sort((a, b) => a.v - b.v);
        const out = [];
        for (const e of list) if (!out.some(o => (o.m & e.m) === e.m)) out.push(e);
        return out;
      };
      const options = L => {
        let r = listMemo.get(L);
        if (r) return r;
        const all = new Map();
        for (const n of db.lists[L]) {
          if (!fine(n)) continue;
          for (const e of part(n)) { const o = all.get(e.m); if (!o || e.v < o.v) all.set(e.m, e); }
        }
        listMemo.set(L, r = prune([...all.values()]));
        return r;
      };
      const part = n => {
        let r = memo.get(n);
        if (r) return r;
        const it = db.items[n];
        const own = (it.gun ? 0 : cost(n)) - charge.e * it.ergo + charge.r * (it.recoil || 0) * kr + charge.w * it.weight;
        let list = [{ m: mask[n], v: own, n, prev: null }];
        it.slots.forEach((s, k) => {
          if (!list.length) return;
          const opt = closed.has(s.id) ? [] : options(s.list);
          if (s.req && !opt.length) { list = []; return; }
          if (!opt.length) return;
          const next = new Map();
          const put = (m, v, a, e) => { const o = next.get(m); if (!o || v < o.v) next.set(m, { m, v, n, prev: a, slot: k, kid: e }); };
          for (const a of list) {
            if (!s.req) { const o = next.get(a.m); if (!o || a.v < o.v) next.set(a.m, a); }
            for (const e of opt) if (s.req || e.v < 0 || (e.m & ~a.m)) put(a.m | e.m, a.v + e.v, a, e);
          }
          list = prune([...next.values()]);
        });
        memo.set(n, list);
        return list;
      };
      const top = part(gun).find(e => (e.m & full) === full);
      if (!top) return null;
      const tree = e => { const node = { n: e.n, kids: {} }; for (let x = e; x; x = x.prev) if (x.kid) node.kids[x.slot] = tree(x.kid); return node; };
      return { v: top.v, build: tree(top) };
    }

    // Every part and slot that can't be on the gun together with this one, whichever of the two says so.
    const foeMemo = new Map(), it0 = n => db.items[n].not || [];
    function clashesOf(n) {
      let r = foeMemo.get(n);
      if (r) return r;
      const it = db.items[n], parts = new Set(it.not || []);
      db.items.forEach((x, m) => { if (x.not?.includes(n) || it.notCats?.some(c => x.cats.includes(c)) || x.notCats?.some(c => it.cats.includes(c))) parts.add(m); });
      parts.delete(gun);
      foeMemo.set(n, r = { parts, slots: new Set(it.notSlots || []) });
      return r;
    }

    // The same with clashes settled, best first.
    function clean(charge, cost, lim) {
      const open = [{ banned: new Set(), closed: new Set() }];
      let done = null;
      for (let i = 0; i < 150 && open.length; i++) {
        for (const o of open) if (!('got' in o)) o.got = best(charge, cost, lim, o.banned, o.closed);
        const live = open.filter(o => o.got).sort((a, b) => a.got.v - b.got.v);
        if (!live.length) return null;
        const o = live[0];
        const c = clashes(db, o.got.build)[0];
        if (!c) { done = o.got.build; break; }
        open.length = 0; open.push(...live.slice(1));
        open.push(...without(c, o));
      }
      return done;
    }
    // Two ways out of a clash: either the part isn't on the gun, or nothing that clashes with it is.
    function without(c, { banned, closed }) {
      const out = [], n = c.a.n, foes = clashesOf(n);
      if (n !== gun && !must.includes(n)) out.push({ banned: new Set(banned).add(n), closed });
      const withGun = n !== gun && (it0(n).includes(gun) || it0(gun).includes(n));
      if (!withGun && !must.some(m => foes.parts.has(m))) out.push({ banned: new Set([...banned, ...foes.parts]), closed: new Set([...closed, ...foes.slots]) });
      return out;
    }

    const over = s => ({ e: E === undefined ? 0 : Math.max(0, E - s.ergo), r: R === undefined ? 0 : Math.max(0, s.recoil - R), w: W === undefined ? 0 : Math.max(0, s.weight - W) });
    let found = null;
    const near = { over: null, build: null, kit: null }, seen = new Map();
    for (const kit of kits) {
      if (found && kit.cost >= found.cost) continue; // the gun alone costs more than a whole build that passes
      const spareOf = new Map();
      for (const n of kit.parts) spareOf.set(n, (spareOf.get(n) || 0) + 1);
      const cost = n => (spareOf.has(n) ? -1 : price(n)); // what comes on the gun is free, and stays on if nothing speaks against it
      const real = b => bill(b, kit, price).cost;
      const keep = b => {
        if (!check(db, b, req).ok || pins.some(n => !walk(b).some(p => p.n === n))) return false;
        const c = real(b);
        if (c < Infinity && (!found || c < found.cost)) found = { build: b, cost: c, kit };
        return true;
      };
      for (const lim of sides) {
        let charge = { e: 0, r: 0, w: 0 }, lo = null, hi = null;
        for (let i = 0; i < maxTries; i++) {
          const b = clean(charge, cost, lim);
          opts.trace?.({ i, charge, s: b && stats(db, b), v: b && b.v });
          if (!b) break;
          const o = over(stats(db, b));
          if (seen.size < 24) seen.set(JSON.stringify(b), { b, kit });
          if (!o.e && !o.r && !o.w) {
            const ok = keep(b);
            hi = charge;
            if (!ok || !lo) break; // something other than the numbers fails, or it passed without any charge
          } else {
            const far = (E ? o.e / E : 0) + (R ? o.r / R : 0) + (W ? o.w / W : 0);
            if (!near.build || far < near.over) { near.over = far; near.build = b; near.kit = kit; }
            lo = charge;
          }
          if (hi) { // closing in on the smallest charge that passes
            if (i > maxTries - 4) break;
            charge = { e: ((lo?.e || 0) + hi.e) / 2, r: ((lo?.r || 0) + hi.r) / 2, w: ((lo?.w || 0) + hi.w) / 2 };
            if (Math.abs(hi.e - lo.e) + Math.abs(hi.r - lo.r) + Math.abs(hi.w - lo.w) < 1 || Math.abs(1 - (lo.e + lo.r + lo.w) / (hi.e + hi.r + hi.w)) < 0.04) break;
          } else {
            const up = (x, short, start) => (short > 0 ? Math.max(start, x * 4) : x);
            charge = { e: up(charge.e, o.e, 100), r: up(charge.r, o.r, 15), w: up(charge.w, o.w, 2000) };
          }
        }
      }
      if (found && found.kit === kit) trim(found, b => real(b), keep);
    }
    // Swaps single parts for cheaper ones, and takes off what isn't needed, while it still passes.
    function trim(f, real, keep) {
      for (let round = 0; round < 25; round++) {
        const before = f.cost;
        for (const p of walk(f.build).slice(1)) {
          const s = db.items[p.parent.n].slots[p.slot], cur = found.build;
          const path = pathTo(cur, p.node); if (!path) continue;
          const cands = [...(s.req ? [] : [null]), ...db.lists[s.list].filter(n => n !== p.n && price(n) < Infinity)];
          for (const n of cands) {
            const b = n === null ? drop(cur, path) : swap(db, cur, path, n, price);
            if (b && real(b) < found.cost) keep(b);
          }
          if (found.build !== cur) break;
        }
        f = found;
        if (f.cost >= before) break;
      }
    }
    const lack = o => (E ? o.e / E : 0) + (R ? o.r / R : 0) + (W ? o.w / W : 0), all = b => lack(over(stats(db, b)));
    const sound = b => { const c = check(db, b, req); return !c.clashes.length && !c.gaps.length && c.rows.every(x => x.ok || ['ergo', 'recoil', 'weight'].includes(x.key)) && pins.every(n => walk(b).some(p => p.n === n)); };
    // Now and then a build passes that no charge leads to: from the builds seen on the way, swaps parts one at a time toward it.
    const sure = found || !opts.prove ? false : impossible();
    if (!found && !sure && (opts.prove || opts.repair)) for (const { b, kit } of seen.values()) climb(b, kit);
    // Fewer parts he can't get than the charges led to? Not if that's certain; otherwise the same search from the builds that lack fewer.
    let fewest = !found || missing(found.build, found.kit) === 0;
    if (!fewest && opts.fewest) for (let round = 0; round < 6 && !fewest; round++) {
      const have = missing(found.build, found.kit), low = least(have);
      fewest = low.bound >= have;
      if (fewest) break;
      for (const b of low.builds) if (missing(b, found.kit) < have) climb(b, found.kit, have - 1);
      if (missing(found.build, found.kit) >= have) break;
    }

    function missing(b, kit) { return bill(b, kit, price).missing; }
    // most: parts he can't get that the build may hold.
    function climb(from, kit, most = Infinity) {
      const real = b => bill(b, kit, price).cost, fine = b => sound(b) && (most === Infinity || missing(b, kit) <= most);
      let cur = from, short = all(cur);
      for (let step = 0; step < 8 && short > 0; step++) {
        let best = null;
        for (const { slot, k, node } of walk(cur).flatMap(p => db.items[p.n].slots.map((slot, k) => ({ slot, k, node: p.node })))) {
          const path = [...pathTo(cur, node), k];
          for (const n of [...(slot.req || !node.kids[k] ? [] : [null]), ...db.lists[slot.list]]) {
            if (n !== null && price(n) === Infinity && !kit.parts.includes(n)) continue;
            const b = n === null ? drop(cur, path) : swap(db, cur, path, n, price), v = b && all(b);
            if (b && v < short - 1e-9 && (!best || v < best.v) && fine(b)) best = { b, v };
          }
        }
        if (!best) break;
        cur = best.b; short = best.v;
        if (short > 0 && short < near.over) { near.over = short; near.build = cur; near.kit = kit; }
      }
      if (short > 0 || !fine(cur) || real(cur) === Infinity) return;
      const keep = b => check(db, b, req).ok && fine(b) && real(b) < found.cost && (found = { build: b, cost: real(b), kit }, true);
      if (!found || real(cur) < found.cost) { found = { build: cur, cost: real(cur), kit }; trim(found, real, keep); }
    }
    // At least how many parts he can't get a passing build has to have: counts only those, plus a charge for what the quest's
    // numbers are short (the same reckoning as in impossible), and looks for the charges that say the most. have: what's been found.
    function least(have) {
      const free = new Set(kits.flatMap(k => k.parts)), none = new Set(), gunToo = Math.min(...kits.map(k => (k.cost >= MISSING ? 1 : 0)));
      const cost = n => { const p = free.has(n) ? 0 : price(n); return p === Infinity ? Infinity : p >= MISSING ? 1 : p * 1e-9; };
      const builds = new Map(), goal = have - gunToo;
      // The most the charges say with these parts left out, and the last clash seen on the way.
      const say = (lim, { banned, closed }, tries) => {
        const c = { e: 0, r: 0, w: 0 };
        let top = -Infinity, clash = null;
        for (let i = 0; i < tries; i++) {
          const b = best(c, cost, lim, banned, closed);
          if (!b) return { top: Infinity };
          const st = stats(db, b.build), v = b.v + c.e * (E || 0) + c.r * (kr - (R || 0)) - c.w * (W || 0);
          if (v > top) top = v;
          if (Math.ceil(top - 1e-3) >= goal) return { top };
          if (sound(b.build)) builds.set(JSON.stringify(b.build), b.build);
          clash = clashes(db, b.build)[0] || clash;
          // Each number's share of what's short, against what it asks for.
          const g = { e: E ? (E - st.ergo) / E : 0, r: R ? (st.recoil - R) / R : 0, w: W ? (st.weight - W) / W : 0 };
          const at = { e: c.e > 0 || g.e > 0 ? g.e : 0, r: c.r > 0 || g.r > 0 ? g.r : 0, w: c.w > 0 || g.w > 0 ? g.w : 0 };
          const size = at.e ** 2 + at.r ** 2 + at.w ** 2;
          if (size < 1e-12) break;
          const step = ((goal - v) / size) * (i < tries / 2 ? 1 : 0.5);
          if (E) c.e = Math.max(0, c.e + (step * at.e) / E);
          if (R) c.r = Math.max(0, c.r + (step * at.r) / R);
          if (W) c.w = Math.max(0, c.w + (step * at.w) / W);
        }
        return { top, clash };
      };
      // Parts that can't go together may be what makes it hard: then each way out of the clash has to need that many.
      let left = 60;
      const low = sides.map(lim => {
        const open = [{ banned: none, closed: none }];
        let worst = Infinity;
        while (open.length) {
          const o = open.pop(), { top, clash } = say(lim, o, 40);
          if (Math.ceil(top - 1e-3) >= goal) { worst = Math.min(worst, top); continue; }
          if (!clash || --left < 0) return top;
          open.push(...without(clash, o));
        }
        return worst;
      });
      if (opts.trace) opts.trace({ low, have, left });
      return { bound: Math.ceil(Math.min(...low) - 1e-3) + gunToo, builds: [...builds.values()].slice(-30) };
    }
    if (!found) return { build: null, near: near.build, nearKit: near.kit, why: near.build ? 'numbers' : 'parts', ...(opts.prove ? { proven: sure } : {}) };
    return { build: found.build, kit: found.kit, ...(opts.fewest ? { fewest } : {}), ...bill(found.build, found.kit, price) };

    // Is it certain that no build can pass? Adds up what every rule is short, weighted; when even the best build for that sum,
    // clashes ignored and money no object, is short, no build passes them all.
    function impossible() {
      const free = new Set(kits.flatMap(k => k.parts)), cost = n => (free.has(n) || price(n) < Infinity ? 0 : Infinity), none = new Set();
      return sides.every(lim => {
        const c = { e: E === undefined ? 0 : 1, r: R === undefined ? 0 : 0.2, w: W === undefined ? 0 : 5 };
        for (let i = 0; i < 60; i++) {
          const b = best(c, cost, lim, none, none);
          if (!b) return true;
          if (b.v + c.e * (E || 0) + c.r * (kr - (R || 0)) - c.w * (W || 0) > 1e-6) return true;
          const st = stats(db, b.build), f = 1 / (1 + i / 4);
          if (E !== undefined) c.e *= Math.exp(f * Math.sign(E - st.ergo) * 0.4);
          if (R !== undefined) c.r *= Math.exp(f * Math.sign(st.recoil - R) * 0.4);
          if (W !== undefined) c.w *= Math.exp(f * Math.sign(st.weight - W) * 0.4);
        }
        return false;
      });
    }
  }

  // What a build costs on top of the gun it starts from: { cost, buy: parts to get, left: parts of that gun not used, missing }.
  function bill(build, kit, price) {
    const have = [...(kit?.parts || [])], buy = [];
    let cost = kit?.cost || 0, missing = cost >= MISSING ? 1 : 0;
    for (const { n } of walk(build).slice(1)) {
      const i = have.indexOf(n);
      if (i >= 0) { have.splice(i, 1); continue; }
      const p = price(n);
      buy.push(n); cost += p;
      if (p >= MISSING) missing++;
    }
    return { cost, buy, left: have, missing };
  }

  // The build for a quest: from what he can get now if that can be done, otherwise with as few other parts as it takes.
  // { build, kit, cost, buy, left, missing } or { build: null, near, why }; proven: it's certain that what he can get isn't enough;
  // fewest: it's certain that no build does with fewer parts he can't get; close: the nearest to passing from what he can get.
  function find(db, req, { price, kits, pins = [], trace }) {
    const now = { price: n => { const p = price(n); return p >= MISSING ? Infinity : p; }, kits: kits.filter(k => k.cost < MISSING) };
    const can = solve(db, req, { ...now, pins, prove: true });
    if (can.build) return can;
    const r = solve(db, req, { price, kits, pins, repair: true, fewest: true, trace });
    return { ...r, proven: can.proven || !now.kits.length || (r.fewest && r.missing > 0), close: closest(db, req, { ...now, pins }) };
  }

  // The build that comes nearest to passing with only what these prices let in: whatever can't be had at all is left out, the
  // magazine is the biggest there is, and the rest passes or falls as little short as it can. { build, kit, ..., rows that fail } or null.
  function closest(db, req, { price, kits, pins = [] }) {
    if (!kits.length) return null;
    const run = q => solve(db, q, { price, kits, pins, repair: true, maxTries: 40 }), done = r => r.build || r.near;
    let q = { ...req }, r = run(q);
    if (!done(r)) {
      // What can be had by itself, each thing the quest wants on its own.
      const alone = x => !!solve(db, { gun: req.gun, mag: false, rules: [], parts: [], cats: [], ...x }, { price, kits, maxTries: 1 }).build;
      const size = req.rules.filter(x => x.key === 'w' || x.key === 'h');
      const caps = [...new Set(db.items.filter((it, n) => it.cap && (price(n) < Infinity || kits.some(k => k.parts.includes(n)))).map(it => it.cap))].sort((a, b) => b - a);
      q = { ...req, parts: req.parts.filter(n => alone({ parts: [n] })), cats: req.cats.filter(c => alone({ cats: [c] })), rules: req.rules.flatMap(x => {
        if (x.key === 'range' && !alone({ rules: [x] })) return [];
        if (x.key !== 'cap' || x.op !== '>=' || alone({ rules: [x, ...size] })) return [x];
        const v = caps.find(c => c < x.value && alone({ rules: [{ ...x, value: c }, ...size] }));
        return v ? [{ ...x, value: v }] : [];
      }) };
      r = run(q);
      // Each can be had, but not together: fewer of them, from the last.
      while (!done(r) && (q.parts.length || q.cats.length)) { q = q.cats.length ? { ...q, cats: q.cats.slice(0, -1) } : { ...q, parts: q.parts.slice(0, -1) }; r = run(q); }
      if (!done(r)) return null;
    }
    const build = done(r), kit = r.build ? r.kit : r.nearKit;
    return { build, kit, ...bill(build, kit, price), fails: check(db, build, req).rows.filter(x => !x.ok) };
  }

  // One slot of a passing build: what else can go there. Each part: 'swap' (just put it on), 'rebuild' (works once other
  // parts change too; the new build comes with it) or 'no', with why: { rows that fail, clashes, gaps, more: how many more
  // parts he can't get it would take }.
  function other(db, req, build, path, n, { price, kits, kit, pins = [] }) {
    // Never a build that lacks more than the one there is, but for the part itself.
    const most = bill(build, kit, price).missing + (n !== null && price(n) >= MISSING && !(kit?.parts || []).includes(n) ? 1 : 0);
    const b = n === null ? drop(build, path) : swap(db, build, path, n, price);
    const c = b && check(db, b, req), x = b && bill(b, kit, price);
    if (c?.ok && x.missing <= most) return { how: 'swap', build: b, kit, ...x };
    const why = { rows: c ? c.rows.filter(y => !y.ok) : [], clashes: c ? [...new Set(c.clashes.flatMap(y => [y.a.n, y.b.n]))].filter(m => m !== n) : [], gaps: c ? c.gaps.map(g => g.slot.name) : [], more: c?.ok ? x.missing - most : 0 };
    if (n === null) return { how: 'no', why };
    const r = solve(db, req, { price, kits, pins: [...pins, n], maxTries: 30 });
    if (r.build && r.missing <= most) return { how: 'rebuild', ...r };
    return { how: 'no', why: { ...why, more: r.build ? r.missing - most : why.more } };
  }

  // Slot numbers from the gun to a part of the build.
  function pathTo(build, node, path = []) {
    if (build === node) return path;
    for (const k of Object.keys(build.kids)) { const r = pathTo(build.kids[k], node, [...path, Number(k)]); if (r) return r; }
    return null;
  }
  const nodeAt = (build, path) => path.reduce((n, k) => n?.kids[k], build);
  function drop(build, path) {
    const b = copy(build), up = nodeAt(b, path.slice(0, -1));
    if (!up) return null;
    delete up.kids[path[path.length - 1]];
    return b;
  }
  // Another part in one slot. What sat on the old part moves over where it fits, and slots that have to be filled get the
  // cheapest part that fits. price is left out to put a part on by hand (then empty slots stay empty).
  function swap(db, build, path, n, price = null) {
    const b = copy(build), up = nodeAt(b, path.slice(0, -1)), k = path[path.length - 1];
    if (!up) return null;
    const old = up.kids[k], node = { n, kids: {} }, spare = old ? Object.values(old.kids) : [];
    up.kids[k] = node;
    const seat = to => db.items[to.n].slots.forEach((s, i) => {
      const at = spare.findIndex(x => db.lists[s.list].includes(x.n));
      if (at >= 0) to.kids[i] = spare.splice(at, 1)[0];
    });
    seat(node);
    if (price) for (let guard = 0; guard < 12; guard++) {
      const g = gaps(db, node)[0];
      if (!g) break;
      const pick = db.lists[g.slot.list].filter(x => price(x) < Infinity).sort((x, y) => price(x) - price(y))[0];
      if (pick === undefined) return null;
      g.node.kids[g.k] = { n: pick, kids: {} };
    }
    return b;
  }

  return { walk, copy, stats, fromParts, clashes, gaps, questRules, check, solve, find, closest, other, bill, swap, drop, pathTo, nodeAt, MISSING, RULES };
})();
if (typeof module === 'object') module.exports = Gunsmith;
