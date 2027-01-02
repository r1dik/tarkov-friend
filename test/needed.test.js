'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { needsIndex, oneFactionEach } = require('../lib/loot');
const { neededList } = require('../lib/needed');

// Shaped like Drip-Out: one quest for each faction, each wanting "any of" several rigs.
const rigs = [{ id: 'rigA' }, { id: 'rigB' }, { id: 'rigC' }];
const tasks = [
  { id: 'dripB', name: 'Drip-Out - Part 1', factionName: 'BEAR', objectives: [{ id: 'o1', type: 'giveItem', count: 100, foundInRaid: true, description: 'Hand over any found in raid rigs', items: rigs }] },
  { id: 'dripU', name: 'Drip-Out - Part 1', factionName: 'USEC', objectives: [{ id: 'o1', type: 'giveItem', count: 100, foundInRaid: true, description: 'Hand over any found in raid rigs', items: rigs }] },
  { id: 'single', name: 'Gunsmith', factionName: 'Any', objectives: [{ type: 'giveItem', count: 1, items: [{ id: 'rigA' }] }] },
];
const items = [{ id: 'rigA', name: 'Rig A' }, { id: 'rigB', name: 'Rig B' }, { id: 'rigC', name: 'Rig C' }];

test('needed items: a faction pair counts once and "any of" items make one row', () => {
  const list = neededList(needsIndex(tasks, {}, []), items, { 'any:Drip-Out - Part 1#0': 30 });
  const any = list.filter(r => r.group);
  assert.strictEqual(any.length, 1, 'one row for the rigs, not one per faction');
  assert.strictEqual(any[0].total, 100);
  assert.strictEqual(any[0].need, 70);
  assert.strictEqual(any[0].anyCount, 3);
  assert.strictEqual(any[0].name, 'Hand over any found in raid rigs');
  const a = list.find(r => r.id === 'rigA');
  assert.strictEqual(a.total, 1, 'Rig A keeps only the quest that wants that exact rig');
  assert.ok(!list.find(r => r.id === 'rigB'), 'Rig B has no need of its own');
});

test('needed items: the started faction twin is kept, and a done twin drops both', () => {
  assert.deepStrictEqual(oneFactionEach(tasks, { dripU: 'active' }).map(t => t.id), ['dripU', 'single']);
  assert.deepStrictEqual(oneFactionEach(tasks, { dripB: 'done' }).map(t => t.id), ['single']);
  const idx = needsIndex(tasks, {}, []);
  assert.strictEqual(idx.get('rigB').length, 1, 'the loot check still knows Rig B counts toward Drip-Out');
});
