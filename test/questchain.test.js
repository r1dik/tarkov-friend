'use strict';
// Quest rewards and trader needs, from the shapes tarkov.dev's files and GraphQL use (seen Dec 18 2026).
const test = require('node:test');
const assert = require('node:assert');
const { normalizeJsonTasks, normalizeRewards, normalizeTraderReqs } = require('../lib/tarkovdev');

const THERAPIST = '54cb57776803fa99248b456e';
const RUB = '5449016a4bdc2d6f028b456f';

test('rewards from the prebuilt tasks file get names', () => {
  const data = { tasks: { a: {
    id: 'a', name: 'First in Line', trader: THERAPIST, experience: 3000, taskRequirements: [], objectives: [],
    traderRequirements: [{ id: 'x', requirementType: 'level', compareMethod: '>=', value: 2, trader: THERAPIST }],
    finishRewards: {
      traderStanding: [{ standing: 0.1, trader: THERAPIST }],
      items: [{ item: RUB, count: 80000, attributes: {} }],
      offerUnlock: [{ id: 'o', level: 2, item: 'salewa', count: 1, contains: [], trader: THERAPIST }],
      skillLevelReward: [{ level: 2, skill: 'StressResistance' }],
      traderUnlock: ['jaeger'],
      craftUnlock: [{ level: 1, station: 'medstation', item: 'salewa', count: 60 }],
      achievement: ['ach'], customization: [], traderDialogueUnlock: [], locationUnlock: [],
    },
    startRewards: { items: [] },
  } } };
  const traders = { traders: { [THERAPIST]: { name: 'Therapist', normalizedName: 'therapist' }, jaeger: { name: 'Jaeger' } } };
  const dict = { [`${RUB} Name`]: 'Roubles', [`${RUB} ShortName`]: 'RUB', 'salewa Name': 'Salewa first aid kit', 'salewa ShortName': 'Salewa' };
  const [t] = normalizeJsonTasks(data, new Map(), traders, dict, new Map([['medstation', 'Medstation']]));
  assert.deepEqual(t.rewards, {
    items: [{ id: RUB, name: 'Roubles', shortName: 'RUB', count: 80000 }],
    standing: [{ trader: 'Therapist', standing: 0.1 }],
    offers: [{ trader: 'Therapist', level: 2, item: { id: 'salewa', name: 'Salewa first aid kit', shortName: 'Salewa' } }],
    skills: [{ name: 'Stress Resistance', level: 2 }],
    traders: ['Jaeger'],
    crafts: [{ station: 'Medstation', level: 1, item: { id: 'salewa', name: 'Salewa first aid kit', shortName: 'Salewa' }, count: 60 }],
  });
  assert.deepEqual(t.traderRequirements, [{ trader: 'Therapist', type: 'level', compare: '>=', value: 2 }]);
  assert.equal(JSON.parse(JSON.stringify(t)).finishRewards, undefined, 'the raw rewards are not sent on');
});

test('rewards from GraphQL', () => {
  const r = normalizeRewards({ items: [{ item: { id: 'i', name: 'Salewa first aid kit', shortName: 'Salewa' }, count: 2 }], traderStanding: [{ trader: { id: THERAPIST, name: 'Therapist' }, standing: 0.02 }], skillLevelReward: [{ name: 'Endurance', level: 1 }], traderUnlock: [{ id: 'j', name: 'Jaeger' }] });
  assert.deepEqual(r.items, [{ id: 'i', name: 'Salewa first aid kit', shortName: 'Salewa', count: 2 }]);
  assert.deepEqual(r.standing, [{ trader: 'Therapist', standing: 0.02 }]);
  assert.deepEqual(r.skills, [{ name: 'Endurance', level: 1 }]);
  assert.deepEqual(r.traders, ['Jaeger']);
  assert.deepEqual(normalizeRewards(null), { items: [], standing: [], offers: [], skills: [], traders: [], crafts: [] });
  assert.deepEqual(normalizeTraderReqs([{ trader: { id: 'f', name: 'Fence' }, requirementType: 'reputation', compareMethod: '>=', value: 1 }]), [{ trader: 'Fence', type: 'reputation', compare: '>=', value: 1 }]);
});
