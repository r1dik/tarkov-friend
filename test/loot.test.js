'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { needsIndex, withNeeds, popupText } = require('../lib/loot');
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
  assert.strictEqual(popupText(res[0]), 'Gas analyzer|₽30,000 (₽15,000 a slot)|Quest: Spa Tour - Part 7 (FIR)');
});

test('hideout data: the prebuilt file shape with plain item ids', () => {
  const out = normalizeHideout({ data: { stations: { a: { name: 'Lavatory', levels: [{ level: 1, itemRequirements: [{ item: 'x', quantity: 3 }] }] } } } });
  assert.deepStrictEqual(out, [{ station: 'Lavatory', level: 1, items: [{ id: 'x', count: 3 }] }]);
  assert.throws(() => normalizeHideout({ data: {} }), /no upgrades/);
});
