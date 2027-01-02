'use strict';
// The Gunsmith tab's picture of a gun: which picture is shown, where each slot sits, and where the tiles go.
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/gunview-core');
const G = require('../public/gunsmith-core');
const POINTS = require('../public/gunpoints');
const { normalizeGuns } = require('../lib/gunsmith');

const V_ = '55802f4a4bdc2ddb688b4569', F_ = '550aa4154bdc2dd8348b456b', G_ = '55802f3e4bdc2de7118b4584';
const slot = (id, name, allowed, required = false) => ({ id, nameId: `mod_${id.replace(/^\w+-/, '')}`, name, required, filters: { allowedItems: allowed } });
const mod = (id, cat, slots = []) => ({ id, name: `${id} part`, shortName: id, weight: 0.1, categories: ['x', cat], iconLink: `https://a/${id}-icon.webp`, conflictingItems: [], properties: { propertiesType: 'ItemPropertiesWeaponMod', slots } });
const kit = (id, parts, std) => ({ id, name: `Gun ${id}`, width: 5, height: 2, gridImageLink: `https://a/${id}-grid-image.webp`, containsItems: ['gun', ...parts].map(item => ({ item, count: 1 })), properties: { propertiesType: 'ItemPropertiesPreset', baseItem: 'gun', default: std } });
const db = normalizeGuns({ items: [
  { id: 'gun', name: 'Gun', shortName: 'Gun', width: 2, height: 1, categories: ['weapon'], gridImageLink: 'https://a/gun-grid-image.webp', containsItems: [],
    properties: { propertiesType: 'ItemPropertiesWeapon', ergonomics: 40, recoilVertical: 100, recoilHorizontal: 300, slots: [slot('g-reciever', 'Receiver', ['upper'], true), slot('g-magazine', 'Magazine', ['mag', 'drum']), slot('g-stock', 'Stock', ['stock', 'stock2']), slot('g-pistol_grip', 'Pistol Grip', ['grip']), slot('g-launcher', 'Ubgl', [])] } },
  mod('upper', V_, [slot('u-barrel', 'Barrel', ['barrel']), slot('u-handguard', 'Handguard', ['guard']), slot('u-scope', 'Scope', ['mount', 'dot'])]),
  mod('barrel', V_, [slot('b-muzzle', 'Muzzle', ['brake'])]), mod('brake', F_, [slot('k-muzzle', 'Muzzle', ['can'])]), mod('can', F_),
  mod('guard', V_, [slot('h-mount_000', 'Mount', ['rail']), slot('h-mount_001', 'Mount', ['rail']), slot('h-mount_002', 'Mount', ['rail']), slot('h-foregrip', 'Foregrip', ['fore'])]), mod('rail', G_, [slot('r-tactical', 'Tactical', ['laser'])]),
  mod('mount', G_, [slot('m-scope', 'Scope', ['dot'])]), mod('dot', F_), mod('fore', F_), mod('laser', F_), mod('mag', G_), mod('drum', G_), mod('stock', G_), mod('stock2', G_), mod('grip', V_),
  kit('plain', ['upper', 'barrel', 'guard', 'brake', 'mag', 'stock', 'grip'], true), kit('quiet', ['upper', 'barrel', 'guard', 'brake', 'can', 'drum', 'stock2', 'grip', 'mount', 'dot']), kit('new', ['upper', 'barrel', 'guard', 'brake', 'drum', 'stock', 'grip']),
] });
const at = id => db.items.findIndex(i => i.id === id);
const RAW = { b: [50, 100, 950, 900], a: 2500, mz: [55, 350], br: [150, 350], hg: [200, 300, 500, 400], rc: [600, 330], mg: [560, 700], pg: [700, 650], st: [850, 400], sc: [600, 250] };
const pts = { plain: RAW, quiet: RAW };
const build = parts => G.fromParts(db, at('gun'), parts.map(at)).build;
const all = ['upper', 'barrel', 'guard', 'brake', 'mag', 'stock', 'grip'];

test('gun picture: the closest ready-made build, and what differs is said', () => {
  const p = V.picture(db, build(all), pts);
  assert.deepStrictEqual([p.kit.id, p.missing, p.extra], ['plain', [], []]);
  const q = V.picture(db, build(['upper', 'barrel', 'guard', 'brake', 'can', 'drum', 'stock2', 'grip', 'fore']), pts);
  assert.strictEqual(q.kit.id, 'quiet');
  assert.deepStrictEqual(q.missing, [at('fore')]);
  assert.deepStrictEqual(q.extra.map(n => db.items[n].id), ['mount', 'dot']);
  // An exact match whose spots aren't known loses to one with spots.
  assert.strictEqual(V.picture(db, build(['upper', 'barrel', 'guard', 'brake', 'drum', 'stock', 'grip']), pts).kit.id, 'plain');
  assert.strictEqual(V.big(p.kit.icon), 'https://a/plain-8x.webp');
  assert.strictEqual(V.big('https://a/other.png'), null);
});

test('gun picture: every slot that takes something is listed, with its sort', () => {
  const list = V.slots(db, build(all));
  assert.deepStrictEqual(list.map(s => `${s.path.join('.')} ${s.type} ${s.n === null ? '-' : db.items[s.n].id} ${s.kind}`), ['0 reciever upper v', '0.0 barrel barrel v', '0.0.0 muzzle brake f', '0.0.0.0 muzzle - f', '0.1 handguard guard v', '0.1.0 mount - g', '0.1.1 mount - g', '0.1.2 mount - g', '0.1.3 foregrip - f',
    '0.2 scope - g', '1 magazine mag g', '2 stock stock g', '3 pistol_grip grip v']); // the launcher slot takes nothing and is left out
});

test('gun picture: slots sit on the gun, a silencer in front of the brake it goes on', () => {
  const f = V.frame(RAW), list = V.spots(V.slots(db, build(all)), f), by = Object.fromEntries(list.map(s => [s.path.join('.'), s]));
  assert.ok(Math.abs(f.aspect - 2.5 * 900 / 800) < 1e-9);
  assert.ok(list.every(s => s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1));
  assert.ok(by['0.0.0.0'].x < by['0.0.0'].x, 'the tip is the last muzzle');
  assert.ok(by['0.1.0'].x < by['0.1.1'].x && by['0.1.1'].x < by['0.1.2'].x);
  assert.ok(by['2'].x > by['3'].x && by['3'].x > by['0.1'].x);
  // Unknown gun: a rough order only. Known gun without a spot for something: no spot, rather than a wrong one.
  assert.ok(V.spots(V.slots(db, build(all)), null).every(s => s.x !== undefined));
  assert.strictEqual(V.spots(V.slots(db, build(all)), { ...f, st: undefined }).find(s => s.type === 'stock').x, null);
});

const inside = (L, W) => {
  const box = L.tiles.map(t => [t.x, t.y - 16, t.x + L.T, t.y + L.T]);
  box.forEach((b, i) => {
    assert.ok(b[0] >= 0 && b[2] <= W + .5 && b[1] >= 60 && b[3] <= L.H + .5, `tile ${i} is in the window: ${b.map(Math.round)} of ${W}x${Math.round(L.H)}`);
    for (let j = 0; j < i; j++) { const c = box[j]; assert.ok(b[0] >= c[2] - .5 || b[2] <= c[0] + .5 || b[1] >= c[3] - .5 || b[3] <= c[1] + .5, `tiles ${j} and ${i} are apart: ${c.map(Math.round)} / ${b.map(Math.round)}`); }
  });
};
test('gun picture: tiles never lie on each other or leave the window, whatever the size and however many', () => {
  const types = ['muzzle', 'barrel', 'handguard', 'mount', 'scope', 'sight_rear', 'sight_front', 'magazine', 'pistol_grip', 'stock', 'charge', 'tactical', 'foregrip', 'gas_block', 'reciever'];
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const [W, H] of [[860, 480], [1100, 620], [1500, 760], [1900, 900], [3400, 1150]]) for (const aspect of [1.4, 2.6, 6.5]) for (const n of [2, 9, 20, 38, 55]) {
    const tiles = Array.from({ length: n }, (_, i) => ({ type: types[i % types.length], x: i % 11 ? rnd() : null, y: i % 11 ? rnd() : null, up: null }));
    const L = V.layout(tiles, { W, H, aspect });
    inside(L, W);
    assert.ok(L.gun.w >= Math.min(W * .3, 300), `the gun stays big: ${Math.round(L.gun.w)} of ${W} with ${n} tiles, ${aspect}`);
  }
});

test('gun picture: dots on one spot move apart, names keep clear of dots and tiles', () => {
  const dots = V.apart([{ x: 100, y: 100 }, { x: 100, y: 100 }, { x: 103, y: 100 }], 19);
  for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y) > 18);
  const n = V.names([{ x: 100, y: 100 }, { x: 125, y: 100 }, null], ['Bolt', 'Muzzle', 'Stock'], [{ x: 0, y: 90, w: 88, h: 20 }]);
  assert.ok(n[0] === null || n[0].y + 16 < 92 || n[0].y > 108, 'no room left or right');
  assert.ok(n[1] && n[2] === null);
});

test('gun spots: every entry is a box and points inside the picture', () => {
  const ids = Object.keys(POINTS);
  assert.ok(ids.length > 350, `${ids.length} pictures`);
  for (const id of ids) {
    const p = POINTS[id];
    assert.ok(/^\w{20,}$/.test(id) && p.a > 800 && p.b.length === 4 && p.b[0] < p.b[2] && p.b[1] < p.b[3], id);
    for (const [k, v] of Object.entries(p)) if (k !== 'a') assert.ok(v.every(x => Number.isInteger(x) && x >= -20 && x <= 1020), `${id} ${k} ${v}`);
    const f = V.frame(p);
    if (f.st && f.mz) assert.ok(f.st[0] > f.mz[0], `${id}: the stock is behind the muzzle`);
    if (f.pg && f.mz) assert.ok(f.pg[0] > f.mz[0], `${id}: the grip is behind the muzzle`);
  }
});
