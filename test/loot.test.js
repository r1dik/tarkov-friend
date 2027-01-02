'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { needsIndex, wanted, withNeeds, lockedTraders, popupText } = require('../lib/loot');
const { value } = require('../lib/stash');
const { normalizeHideout } = require('../lib/tarkovdev');

const tasks = [
  { id: 't1', name: 'Gunsmith - Part 1', objectives: [{ type: 'giveItem', count: 1, foundInRaid: false, items: [{ id: 'mp133' }] }] },
  { id: 't2', name: 'Spa Tour - Part 7', objectives: [
    { type: 'findItem', count: 2, foundInRaid: true, items: [{ id: 'gp' }] },
    { type: 'giveItem', count: 2, foundInRaid: true, items: [{ id: 'gp' }] },
  ] },
  { id: 't3', name: 'Done one', objectives: [{ type: 'giveItem', count: 5, items: [{ id: 'gp' }] }] },
  { id: 't4', name: 'Only find', objectives: [{ type: 'findItem', count: 3, foundInRaid: true, items: [{ id: 'salewa' }] }] },
];

test('loot needs: unfinished quests and hideout upgrades that still want an item', () => {
  const hideout = normalizeHideout({ data: { hideoutStations: [{ name: 'Medstation', levels: [{ level: 1, itemRequirements: [{ item: { id: 'salewa' }, count: 2 }] }, { level: 2, itemRequirements: [] }] }] } });
  assert.deepStrictEqual(hideout, [{ station: 'Medstation', level: 1, items: [{ id: 'salewa', count: 2 }] }]);
  const idx = needsIndex(tasks, { t2: 'active', t3: 'done' }, hideout);
  assert.strictEqual(idx.get('gp').length, 1, 'hand-in counted once, finished quest left out');
  assert.deepStrictEqual(idx.get('gp')[0], { kind: 'quest', task: 'Spa Tour - Part 7', taskId: 't2', count: 2, fir: true, active: true, what: 'hand in' });
  assert.deepStrictEqual(idx.get('salewa').map(n => n.kind), ['quest', 'hideout']);
  assert.strictEqual(idx.get('salewa')[0].what, 'find');
  const res = withNeeds([{ id: 'gp', name: 'Gas analyzer', count: 1, total: 30000 }], [{ id: 'gp', w: 1, h: 2 }], idx);
  assert.strictEqual(res[0].perSlot, 15000);
  assert.strictEqual(res[0].slots, 2);
  assert.strictEqual(popupText(res[0]), 'Gas analyzer|₽30,000 (₽15,000 a slot)|Quest: 2 FIR for Spa Tour - Part 7');
});

test('hideout data: the prebuilt file shape with plain item ids', () => {
  const out = normalizeHideout({ data: { stations: { a: { name: 'Lavatory', levels: [{ level: 1, itemRequirements: [{ item: 'x', quantity: 3 }] }] } } } });
  assert.deepStrictEqual(out, [{ station: 'Lavatory', level: 1, items: [{ id: 'x', count: 3 }] }]);
  assert.throws(() => normalizeHideout({ data: {} }), /no upgrades/);
});

// ---- who pays the most
const sell = o => Object.entries(o).map(([trader, priceRUB]) => ({ trader, priceRUB, price: priceRUB, currency: 'RUB' }));
const goods = [
  { id: 'ledx', name: 'LEDX', basePrice: 300000, lastLow: 600000, avg24h: 610000, w: 1, h: 1, traderSell: sell({ Fence: 242500, Therapist: 426800, Peacekeeper: 397700 }) },
  { id: 'btc', name: 'Physical Bitcoin', basePrice: 400000, noFlea: true, w: 1, h: 1, traderSell: sell({ Fence: 165132, Skier: 290633, Mechanic: 290633 }) },
  { id: 'knife', name: 'Hunting knife', basePrice: 20000, w: 1, h: 2, traderSell: sell({ Fence: 5000, Jaeger: 12000, Ragman: 9000 }) },
  { id: 'gun', name: 'AK', basePrice: 20000, noFlea: true, w: 4, h: 1, types: ['gun'], traderSell: sell({ Prapor: 9490, Mechanic: 10184 }) },
  { id: 'gunkit', name: 'AK Default', basePrice: 30000, noFlea: true, w: 5, h: 2, types: ['preset'], traderSell: sell({ Prapor: 13499, Mechanic: 14487 }) },
  { id: 'vest', name: 'Vest', basePrice: 90000, noFlea: true, w: 3, h: 3, types: ['armor'], traderSell: sell({ Ragman: 49740 }) },
  { id: 'vestkit', name: 'Vest Default', basePrice: 200000, noFlea: true, w: 3, h: 3, types: ['preset'], traderSell: sell({ Ragman: 117038 }) },
  { id: 'junk', name: 'Quest folder', basePrice: 1, w: 1, h: 1, traderSell: sell({ Fence: 0 }) },
  { id: 'round', name: '5.45 BP', basePrice: 300, noFlea: true, w: 1, h: 1, types: ['ammo'], traderSell: sell({ Prapor: 120 }) },
];
const FLEA = { minPlayerLevel: 15, enabled: true, Ti: 0.05, Tr: 0.05 }, SHUT = { ...FLEA, enabled: false, shut: true };
const one = (id, flea, who = {}, count = 1) => withNeeds(value(goods, flea, { playerLevel: 40, intelCenter: 1, ...who }, [{ id, count }]), goods, new Map())[0];

test('best buyer: the flea after its fee, or the best trader where the flea is shut or locked', () => {
  const open = one('ledx', FLEA);
  assert.strictEqual(open.sellTo, 'flea');
  assert.ok(open.each > 426800 && open.each < 600000, 'the fee is taken off');
  assert.match(popupText(open), /^LEDX\|Flea market: ₽[\d,]+$/);
  const shut = one('ledx', SHUT);
  assert.deepStrictEqual([shut.sellTo, shut.trader, shut.each], ['trader', 'Therapist', 426800]);
  assert.strictEqual(shut.later, undefined, 'a season flea that is shut promises nothing');
  assert.strictEqual(popupText(shut), 'LEDX|Therapist: ₽426,800');
  assert.strictEqual(shut.next, undefined, 'a second trader that pays less is no news');
  const near = value([{ ...goods[0], lastLow: 500000, avg24h: 500000 }], FLEA, { playerLevel: 40 }, [{ id: 'ledx' }])[0];
  assert.deepStrictEqual([near.sellTo, near.next], ['flea', { who: 'Therapist', each: 426800 }], 'a trader that pays nearly what the flea does is');
  const low = one('ledx', FLEA, { playerLevel: 5 });
  assert.strictEqual(low.trader, 'Therapist');
  assert.deepStrictEqual(low.later, { who: 'flea', each: open.each, level: 15 });
  assert.match(popupText(low), /^LEDX\|Therapist: ₽426,800\|Flea market: ₽[\d,]+ from level 15$/);
});

test('best buyer: ties, stacks, bare guns and armor, and things nobody buys', () => {
  const btc = one('btc', SHUT);
  assert.deepStrictEqual([btc.trader, btc.also, btc.next], ['Skier', ['Mechanic'], undefined]);
  assert.strictEqual(popupText(btc), 'Physical Bitcoin|Skier or Mechanic: ₽290,633');
  const ammo = one('round', SHUT, {}, 60);
  assert.deepStrictEqual([ammo.each, ammo.total, popupText(ammo)], [120, 7200, '5.45 BP|Prapor: ₽7,200']);
  assert.deepStrictEqual(one('gun', SHUT).kit, { what: 'gun', each: 14487 });
  assert.deepStrictEqual(one('vest', SHUT).kit, { what: 'armor', each: 117038 });
  assert.strictEqual(one('knife', SHUT).kit, undefined);
  const junk = one('junk', SHUT);
  assert.deepStrictEqual([junk.sellTo, junk.total], ['none', 0]);
  assert.match(junk.reason, /No trader buys it, and the season's flea isn't open/);
  assert.strictEqual(popupText(junk), 'Quest folder|Nobody buys it now');
});

test('best buyer: a trader he has not unlocked is only named as paying more later', () => {
  const quests = [
    { id: 'intro', name: 'Introduction', trader: { id: 'm', name: 'Mechanic' }, rewards: { traders: ['Jaeger'] } },
    { id: 'j1', name: 'Acquaintance', trader: { id: 'j', name: 'Jaeger' } }, { id: 'p1', name: 'Debut', trader: { id: 'p', name: 'Prapor' } },
  ];
  const locked = (p, lv) => [...lockedTraders(quests, p, lv)];
  assert.deepStrictEqual(locked({ p1: 'done' }), ['Jaeger']);
  assert.deepStrictEqual(locked({ intro: 'active' }), ['Jaeger']);
  assert.deepStrictEqual(locked({ intro: 'done' }), []);
  assert.deepStrictEqual(locked({ p1: 'done', j1: 'active' }), [], 'a quest of his shows he is there');
  assert.deepStrictEqual(locked({ p1: 'done' }, { j: 2 }), [], 'so does a level');
  assert.deepStrictEqual(locked({}), [], 'nothing known: nobody is left out');
  const r = one('knife', SHUT, { lockedTraders: new Set(['Jaeger']) });
  assert.deepStrictEqual([r.trader, r.each, r.later], ['Ragman', 9000, { who: 'Jaeger', each: 12000 }]);
  assert.strictEqual(popupText(r), 'Hunting knife|Ragman: ₽9,000 (₽4,500 a slot)|Jaeger: ₽12,000 once unlocked');
  assert.strictEqual(one('knife', SHUT).trader, 'Jaeger');
});

// ---- how many are needed
const give = (count, fir, ...ids) => ({ type: 'giveItem', count, foundInRaid: fir, items: ids.map(id => ({ id })) });
const plant = (count, id, optional = false) => ({ type: 'plantItem', count, optional, items: [{ id }] });
const wants = [
  { id: 'door', name: 'The Door', objectives: [plant(1, 'cam'), plant(1, 'cam')] },
  { id: 'eyes', name: 'The Walls Have Eyes', objectives: [plant(1, 'cam'), plant(1, 'cam'), plant(1, 'cam')] },
  { id: 'san', name: 'Sanitary Standards', objectives: [{ type: 'findItem', count: 2, foundInRaid: true, items: [{ id: 'gas' }] }, give(2, true, 'gas'), plant(1, 'gas')] },
  { id: 'line', name: 'First in Line', objectives: [give(3, true, 'ledx', 'salewa')] },
  { id: 'pets', name: "Pets Won't Need It", objectives: [give(5, true, 'ledx', 'salewa', 'gas')] },
  { id: 'clinic', name: 'Private Clinic', objectives: [give(1, true, 'ledx')] },
  { id: 'crisis', name: 'Crisis', objectives: [give(2, true, 'ledx')] },
  { id: 'wheels', name: 'Hot Wheels', objectives: [plant(1, 'mark'), plant(1, 'mark', true)] },
  { id: 'pack', name: 'Hindsight 20/20', objectives: [1, 2, 3].map(() => ({ type: 'plantItem', count: 1, items: [{ id: 'ps' }, { id: 'bp' }] })) },
];
const built = [{ station: 'Medstation', level: 3, items: [{ id: 'ledx', count: 1 }] }, { station: 'Lab', level: 1, items: [{ id: 'cam', count: 2 }] }, { station: 'Lab', level: 2, items: [{ id: 'cam', count: 3 }] }];
const line = (id, { progress = {}, have = {} } = {}) => popupText(withNeeds([{ id, name: id, count: 1, total: 10, sellTo: 'trader', trader: 'Fence' }], [{ id, w: 1, h: 1 }], needsIndex(wants, progress, built), new Set(), have)[0]).split('|').slice(2);

test('how many: every step of a quest counts, found in raid is kept apart, and optional repeats are left out', () => {
  assert.deepStrictEqual(line('cam'), ['Quest: 2 for The Door', 'All 2 quests: 5', 'Hideout: 2 for Lab 1, 5 in all']);
  assert.deepStrictEqual(line('cam', { progress: { eyes: 'active' } })[0], 'Quest: 3 for The Walls Have Eyes', 'the started quest is the one named');
  assert.deepStrictEqual(line('gas'), ['Quest: 3 (2 FIR) for Sanitary Standards', '+1 quest that takes other items too']);
  assert.deepStrictEqual(line('mark'), ['Quest: 1 for Hot Wheels']);
});

test('how many: "any of these" quests are never added to the number', () => {
  assert.deepStrictEqual(line('ledx'), ['Quest: 1 FIR for Private Clinic', 'All 2 quests: 3 FIR, +2 that take other items too', 'Hideout: 1 for Medstation 3']);
  assert.deepStrictEqual(line('salewa'), ['Quest: counts toward 3 FIR for First in Line', '+1 quest that takes other items too']);
  assert.deepStrictEqual(line('ps'), ['Quest: counts toward 3 for Hindsight 20/20']);
  assert.deepStrictEqual(line('ledx', { progress: { line: 'active' } }).slice(0, 2), ['Quest: counts toward 3 FIR for First in Line', 'All 2 quests: 3 FIR, +1 that takes other items too']);
});

test('how many: less what he has set aside, and quests that are done', () => {
  assert.strictEqual(line('cam', { have: { cam: 4 } }).pop(), 'Set aside: 4, 6 to go');
  assert.strictEqual(line('cam', { have: { cam: 12 } }).pop(), 'Set aside: 12, enough');
  assert.deepStrictEqual(line('cam', { progress: { door: 'done', eyes: 'done' } }), ['Hideout: 2 for Lab 1, 5 in all']);
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, name: `Q${i}`, objectives: [give(2, i % 2 === 0, 'x')] }));
  assert.deepStrictEqual({ ...wanted(needsIndex(many, {}, []).get('x')) }, { first: { task: 'Q0', count: 2, fir: 2, any: false }, quests: 12, quest: 24, fir: 12, any: 0, hideout: 0, have: 0, left: 24 }, 'the total comes from the whole list, not the first 8');
});
