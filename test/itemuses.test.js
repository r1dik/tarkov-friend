'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeWorld, findItems, itemUses, sameAs, JOBS } = require('../lib/itemuses');
const { tradeTable } = require('../lib/trades');
const { levelsStillNeeded } = require('../lib/hideout');
const loot = require('../lib/loot');
const { neededList } = require('../lib/needed');
const { EXTRACT_NEEDS, SEASON_NEEDS } = require('../public/extractneeds');

const I = (id, name, shortName, types, more = {}) => ({ id, name, shortName, types, basePrice: 1000, w: 1, h: 1, traderSell: [{ trader: 'Therapist', priceRUB: 500 }], traderBuy: [], ...more });
const GPU = '57347ca924597744596b4e71', FUEL = '5d1b36a186f7742523398433';
const items = [
  I('bolts', 'Bolts', 'Bolts', ['barter']), I('nuts', 'Screw nuts', 'SNuts', ['barter']), I('cola', 'Can of RatCola soda', 'RatCola', ['provisions']),
  I('key', 'Dorm room 114 key', 'Dorm 114', ['keys']), I('key2', 'Dorm room 203 key', 'Dorm 203', ['keys']),
  I('tagA', 'Dogtag BEAR', 'BEAR', ['barter', 'noFlea'], { noFlea: true }), I('tagB', 'Dogtag BEAR', 'BEAR', ['barter', 'noFlea'], { noFlea: true }), I('tagC', 'Dogtag USEC', 'USEC', ['barter', 'noFlea'], { noFlea: true }),
  I('m4', 'Colt M4A1 rifle', 'M4A1', ['gun']), I('m4p', 'Colt M4A1 rifle Default', 'M4A1', ['gun', 'preset'], { traderBuy: [{ trader: 'Skier', priceRUB: 90000, level: 2, quest: 'late' }] }), I('m4x', 'Colt M4A1 rifle SOPMOD', 'M4A1', ['gun', 'preset']),
  I('grip', 'A grip', 'Grip', ['mods']), I('rail', 'A rail', 'Rail', ['mods']), I('round', 'M855', 'M855', ['ammo'], { ammo: { caliber: 'Caliber556x45NATO', damage: 50, pen: 30 } }),
  I('tool', 'Toolset', 'Toolset', ['barter']), I('out', 'Propane tank', 'Propane', ['barter']), I(GPU, 'Graphics card', 'GPU', ['barter']), I(FUEL, 'Metal fuel tank', 'Fuel', ['barter']),
  I('rebel', 'Red Rebel ice pick', 'RedRebel', ['wearable']), I('note', 'Note with code word Voron', 'Voron', ['barter']), I('pack', 'A backpack', 'Pack', ['backpack']),
];
const ref = id => { const i = items.find(x => x.id === id); return { id, name: i.name, shortName: i.shortName }; };
const Q = (id, name, objectives, more = {}) => ({ id, name, trader: { id: 'p', name: 'Prapor' }, factionName: 'Any', objectives, taskRequirements: [], ...more });
const give = (ids, count, more = {}) => ({ id: `g${ids}`, type: 'giveItem', description: 'Hand over', count, items: ids.map(ref), ...more });
const tasks = [
  Q('q1', 'First', [give(['bolts'], 5, { foundInRaid: true }), { type: 'findItem', count: 5, items: [ref('bolts')], foundInRaid: true }]),
  Q('q2', 'Second', [give(['bolts'], 3), give(['bolts', 'nuts'], 4)]),
  Q('q3', 'Tags', [give(['tagA', 'tagB', 'tagC'], 7, { dogTagLevel: 15 }), give(['tagA', 'tagB'], 2)]),
  Q('q4', 'Kill them', [{ type: 'shoot', description: 'Kill 5 with an M4', count: 5, weapons: { count: 1, names: ['Colt M4A1 rifle'], ids: ['m4'] }, wear: { count: 1, names: ['A backpack'], ids: ['pack'] } }]),
  Q('q5', 'Open up', [{ type: 'visit', description: 'Go in', maps: [{ name: 'Customs' }], requiredKeys: [['key', 'key2']] }], { neededKeys: [{ keys: [ref('key')], map: { name: 'Customs' } }] }),
  Q('b', 'Sides', [give(['bolts'], 9)], { factionName: 'BEAR' }), Q('u', 'Sides', [give(['bolts'], 9)], { factionName: 'USEC' }),
  Q('q6', 'In words', [{ type: 'giveItem', description: 'Hand over 10 backpacks', count: 10, foundInRaid: true, itemsText: 'Backpacks, not UN ones' }, { type: 'plantItem', count: 1, itemsText: 'Any Electronics item' }]),
  Q('q7', 'Pays', [], { rewards: { items: [{ id: 'bolts', count: 6 }] } }),
  Q('q8', 'Build', [{ type: 'buildWeapon', description: 'Modify an M4', count: 1, items: [ref('m4')], buildParts: [ref('grip')] }]),
];
const stations = [{ id: 'wb', name: 'Workbench', levels: [{ level: 1, items: [{ id: 'bolts', count: 2 }] }, { level: 2, items: [{ id: 'bolts', count: 4 }] }] }, { id: 'gen', name: 'Generator', levels: [{ level: 1, items: [] }] }];
const crafts = [{ id: 'c', kind: 'craft', stationId: 'wb', station: 'Workbench', level: 2, seconds: 60, inputs: [{ id: 'bolts', count: 3 }, { id: 'tool', count: 1, tool: true }], out: { id: 'out', count: 1 } }];
const barters = [{ id: 'b1', kind: 'barter', traderId: 'sk', trader: 'Skier', level: 2, inputs: [{ id: 'nuts', count: 4 }, { id: 'bolts', count: 1 }], out: { id: 'out', count: 1 } }];
const locks = (...l) => l.map(([keyId, type]) => ({ keyId, type, position: { x: 1, y: 2, z: 3 } }));
const maps = [
  { name: 'Customs', normalizedName: 'customs', locks: locks(['key', 'door'], ['key', 'door'], ['key2', 'trunk']), accessKeys: [], extracts: [{ name: 'Smugglers\' Boat', faction: 'shared', pay: { id: 'note', count: 1 } }] },
  { name: 'Shoreline', normalizedName: 'shoreline', locks: [], accessKeys: [], extracts: [{ name: 'Climber\'s Trail', faction: 'pmc' }] },
  { name: 'Factory', normalizedName: 'factory', locks: locks(['key2', 'door']), extracts: [] }, { name: 'Night Factory', normalizedName: 'night-factory', locks: locks(['key2', 'door']), extracts: [] },
  { name: 'The Lab', normalizedName: 'the-lab', locks: [], accessKeys: [{ id: 'key2', name: 'Dorm' }], extracts: [] },
];
const guns = { items: [{ id: 'm4', name: 'Colt M4A1 rifle', short: 'M4A1', gun: 1, caliber: 'Caliber556x45NATO', slots: [{ list: 0 }] }, { id: 'rail', name: 'A rail', short: 'Rail', slots: [{ list: 1 }] }, { id: 'grip', name: 'A grip', short: 'Grip', slots: [] }], lists: [[1], [2]], kits: [] };
const flea = { minPlayerLevel: 15, Ti: 0.03, Tr: 0.03 };

function world({ progress = {}, built = {}, have = {}, levels = {}, ticked = {}, season = null } = {}) {
  const done = new Set(Object.keys(progress).filter(k => progress[k] === 'done'));
  const rows = tradeTable({ crafts, barters, items, flea, profile: { playerLevel: 5 }, built, traderLevels: levels.Skier ? { sk: levels.Skier } : {}, done });
  return makeWorld({ items, flea, profile: { playerLevel: 5 }, tasks, progress, have, stations, built, rows, ticked, maps, season, guns, lockedTraders: new Set(), levels, done, allergic: new Set() }, levelsStillNeeded(stations, built));
}
const quest = (u, name) => u.quests.find(q => q.task === name);

test('item uses: every kind of use of one item, with done ones kept and marked', () => {
  const u = itemUses(world({ progress: { q1: 'done', q2: 'active' }, built: { wb: 1 } }), 'bolts');
  assert.deepEqual(u.quests.map(q => [q.task, q.status]).sort(), [['First', 'done'], ['Second', 'active'], ['Sides', null]]);
  assert.deepEqual(quest(u, 'First').steps, [{ what: 'hand in', count: 5, fir: true }]); // the find step is the same five
  assert.deepEqual(quest(u, 'Second').steps.map(s => [s.count, s.any?.names || null]), [[3, null], [4, ['Bolts', 'Screw nuts']]]);
  assert.deepEqual(u.hideout.map(h => [h.station, h.level, h.count, h.built, h.next]), [['Workbench', 2, 4, false, true], ['Workbench', 1, 2, true, false]]);
  assert.deepEqual(u.crafts.map(c => [c.out.name, c.available, c.needs, c.mine[0].count, c.others.map(o => o.name)]), [['Propane tank', false, ['Workbench 2'], 3, ['Toolset']]]);
  assert.deepEqual(u.barters.map(b => [b.where, b.level, b.available, b.needs]), [['Skier', 2, false, ['Skier 2']]]);
  assert.deepEqual(u.get.quests, [{ task: 'Pays', trader: 'Prapor', count: 6, status: null }]);
});

test('item uses: what he still needs is the Needed items tab\'s own number', () => {
  const progress = { q1: 'done', q2: 'active' }, built = { wb: 1 }, have = { bolts: 2 };
  const u = itemUses(world({ progress, built, have }), 'bolts');
  const row = neededList(loot.needsIndex(tasks, progress, levelsStillNeeded(stations, built)), items, have).find(r => r.id === 'bolts');
  assert.equal(u.want.left, row.need);
  assert.deepEqual([u.want.quest, u.want.hideout, u.want.have, u.want.left], [12, 4, 2, 14]);
  assert.equal(u.want.any, 0); // Second already counts on its own
});

test('item uses: a tool comes back, a trade he can do says so', () => {
  const w = world({ built: { wb: 2 }, levels: { Skier: 2 } });
  const t = itemUses(w, 'tool');
  assert.equal(t.crafts[0].mine[0].tool, true);
  assert.equal(t.crafts[0].available, true);
  assert.equal(itemUses(w, 'nuts').barters[0].available, true);
});

test('item uses: items of one name are one, and dogtags are no choice of 3', () => {
  const w = world();
  for (const id of ['tagA', 'tagB']) {
    const q = quest(itemUses(w, id), 'Tags');
    assert.deepEqual(q.steps.map(s => [s.count, s.level || null, s.any?.names || null]), [[7, 15, ['Dogtag BEAR', 'Dogtag USEC']], [2, null, null]]);
  }
  assert.equal(findItems(w, 'dogtag').items.length, 2);
});

test('item uses: a gun and its standard build are one; other builds stay out of the search', () => {
  const w = world(), found = findItems(w, 'm4a1').items;
  assert.deepEqual(found.map(i => i.id), ['m4']);
  const u = itemUses(w, 'm4');
  assert.deepEqual([quest(u, 'Kill them').steps[0].what, quest(u, 'Kill them').steps[0].text], ['gun', 'Kill 5 with an M4']);
  assert.equal(quest(u, 'Build').steps[0].what, 'build');
  assert.deepEqual(u.get.traders, [{ trader: 'Skier', level: 2, price: 90000, ok: false, quest: 'a quest' }]);
  assert.equal(quest(itemUses(w, 'grip'), 'Build').steps[0].what, 'part');
});

test('item uses: keys, trunks, extracts and ways in, each map once', () => {
  const w = world(), k = itemUses(w, 'key'), k2 = itemUses(w, 'key2');
  assert.deepEqual(k.places.map(p => [p.kind, p.map, p.spots.length]), [['door', 'Customs', 2]]);
  assert.deepEqual(quest(k, 'Open up').steps, [{ what: 'key', maps: ['Customs'], any: { count: 2, names: ['Dorm room 114 key', 'Dorm room 203 key'] } }]);
  assert.deepEqual(k2.places.map(p => [p.kind, p.map]), [['trunk', 'Customs'], ['door', 'Factory'], ['entry', 'The Lab']]);
  assert.deepEqual(itemUses(w, 'note').places.map(p => [p.extract, p.count, p.pay]), [['Smugglers\' Boat', 1, true]]);
  assert.match(itemUses(w, 'rebel').places[0].text, /Red Rebel/);
});

test('item uses: guns a part fits, straight or through another part, and guns that shoot a round', () => {
  const w = world();
  assert.deepEqual(itemUses(w, 'rail').guns, { part: true, guns: ['M4A1'], straight: ['M4A1'] });
  assert.deepEqual(itemUses(w, 'grip').guns, { part: true, guns: ['M4A1'], straight: [] });
  assert.deepEqual(itemUses(w, 'round').guns, { ammo: '5.56x45 NATO', guns: ['M4A1'] });
  assert.equal(itemUses(w, 'bolts').guns, null);
});

test('item uses: steps told in words, and jobs in the hideout no list has', () => {
  const w = world({ built: { gen: 1 } });
  assert.equal(quest(itemUses(w, 'pack'), 'In words').steps[0].count, 10);
  assert.equal(itemUses(w, 'pack').maybe.length, 0);
  assert.deepEqual(itemUses(w, 'bolts').maybe.map(m => m.text), ['Any Electronics item']);
  assert.deepEqual(itemUses(w, FUEL).jobs, [{ text: 'Fuel for the Generator', station: 'Generator', built: true, guide: true }]);
  assert.equal(itemUses(w, GPU).jobs[0].built, null); // no such station in this list
  assert.equal(JOBS.length, 5);
});

test('item uses: a quest that takes nearly anything is no use of its own', () => {
  const many = Array.from({ length: 1100 }, (_, n) => I(`x${n}`, `Thing ${n}`, `T${n}`, ['barter']));
  items.push(...many);
  tasks.push(Q('any', 'Sell it all', [{ type: 'sellItem', description: 'Sell any items', count: 50, items: items.map(i => ref(i.id)) }]));
  try {
    const w = world(), u = itemUses(w, 'cola');
    assert.deepEqual([u.quests.length, u.broad], [0, ['Sell it all']]);
    assert.equal(findItems(w, 'ratcola').items[0].uses.total, 0);
  } finally { tasks.pop(); items.splice(-1100); }
});

test('item uses: an item with no use at all, and one that isn\'t there', () => {
  const w = world(), u = itemUses(w, 'cola');
  assert.equal(['quests', 'hideout', 'crafts', 'barters', 'circle', 'places', 'jobs'].reduce((n, k) => n + u[k].length, 0), 0);
  assert.equal(u.guns, null);
  const hit = findItems(w, 'rat cola').items;
  assert.deepEqual([hit[0].id, hit[0].uses.total], ['cola', 0]);
  assert.equal(itemUses(w, 'nope'), null);
  assert.equal(findItems(w, 'x').items.length, 0);
});

test('item uses: a name typed whole comes first, then the ones with a use', () => {
  const more = [I('b0', 'Box of bolts', 'BoxB', ['barter']), I('b1', 'Bolts and things', 'BT', ['barter'])];
  items.push(...more);
  try { assert.deepEqual(findItems(world(), 'bolts').items.map(i => i.id), ['bolts', 'b1', 'b0']); } finally { items.splice(-2); }
});

test('item uses: an extract\'s items are named by tarkov.dev\'s names', () => {
  const named = [EXTRACT_NEEDS, SEASON_NEEDS].flatMap(t => Object.values(t)).flatMap(m => Object.values(m)).flat().flatMap(x => x.items || []);
  assert.deepEqual([...new Set(named)].sort(), ['Bushhell ExfilTrack Portable GPS Navigator', 'Factory emergency exit key', 'Object #11SR keycard', 'Paracord', 'RSP-30 reactive signal cartridge (Green)', 'Red Rebel ice pick', 'ZB-014 key', 'ZB-1013 key']);
});

test('item uses: a quest that takes any of several items has the count that Needed items keeps for it', () => {
  const have = { 'any:Tags#0': 3, tagA: 1 };
  const w = world({ progress: { q3: 'active' }, have }), u = itemUses(w, 'tagC'), list = neededList(w.open, items, have);
  assert.deepEqual(u.want.shared, [{ id: 'any:Tags#0', task: 'Tags', taskId: 'q3', total: 7, fir: false, of: 2, have: 3 }]);
  for (const id of ['tagA', 'tagC', 'bolts', 'nuts']) for (const s of itemUses(w, id).want.shared) { const row = list.find(r => r.id === s.id); assert.deepEqual([s.total, s.have], [row.total, row.have], id); }
  assert.equal(itemUses(w, 'tagA').want.have, 1);
  assert.deepEqual(itemUses(w, 'tagA').want.shared.map(s => s.id), ['any:Tags#0', 'any:Tags#1']);
  assert.deepEqual(itemUses(w, 'tool').want.shared, []);
  // Every id of one name is counted as one thing.
  assert.deepEqual(sameAs(items, 'tagB'), ['tagA', 'tagB']);
  assert.deepEqual(sameAs(items, 'nobody'), ['nobody']);
});
