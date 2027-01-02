'use strict';
// The raid planner: maps ranked by the open quests that need them, and what to bring.
const test = require('node:test');
const assert = require('node:assert');
const { planRaids } = require('../public/planner.js');
const { TarkovDev } = require('../lib/tarkovdev');

const M = (n, id = n) => ({ id, normalizedName: n });
const customs = M('customs'), woods = M('woods'), factory = M('factory'), night = M('night-factory'), gz = M('ground-zero'), gz21 = M('ground-zero-21'), labs = M('the-lab'), shore = M('shoreline'), res = M('reserve');
const SAME = { 'night-factory': 'factory', 'ground-zero-21': 'ground-zero' };
const maps = [customs, woods, factory, gz, shore, res].map(m => ({ key: m.normalizedName, name: m.normalizedName.toUpperCase() })).concat([{ key: 'the-lab', name: 'LAB', accessKeys: [{ id: 'card', name: 'Access keycard' }] }]);
const Q = (id, objectives, extra = {}) => ({ id, name: id, factionName: 'Any', objectives, ...extra });
const O = (type, on, extra = {}) => ({ type, maps: on, description: `${type} there`, ...extra });
const plan = (tasks, prog, couldTake) => planRaids({ tasks, status: id => prog[id] || null, couldTake, mapOf: m => ({ key: SAME[m.normalizedName] || m.normalizedName }), maps });
const names = p => p.maps.map(m => `${m.key} ${m.quests.length}/${m.whole}/${m.steps}`);

test('maps are ranked by open quests, then by those that need no other map; done and untaken quests don\'t count', () => {
  const tasks = [
    Q('a', [O('visit', [customs]), O('visit', [woods]), O('giveItem', [])]),
    Q('b', [O('shoot', [customs])]),
    Q('c', [O('visit', [woods]), O('mark', [woods], { markerItem: { id: 'ms', name: 'MS2000' } })]),
    Q('d', [O('visit', [woods])]), Q('later', [O('visit', [woods])]),
    Q('n', [O('shoot', [factory, night])]), Q('g', [O('visit', [gz, gz21]), O('extract', [])]),
  ];
  const p = plan(tasks, { a: 'active', b: 'active', c: 'active', d: 'done', n: 'active', g: 'active' });
  assert.deepEqual(names(p), ['woods 2/1/3', 'customs 2/1/2', 'factory 1/1/1', 'ground-zero 1/1/1']);
  assert.equal(p.open, 5);
  assert.deepEqual(p.maps[1].quests.find(q => q.task.id === 'a').elsewhere, ['WOODS']);
  const more = plan(tasks, { a: 'active', b: 'active' }, t => t.id === 'd' || t.id === 'later');
  assert.deepEqual(names(more), ['woods 3/2/3', 'customs 2/1/2']);
  assert.equal(more.maps[0].open, 1);
});

test('kills on any map, or on nearly every map, don\'t favour one; hand-ins alone need no raid plan', () => {
  const p = plan([
    Q('any', [O('shoot', [])]), Q('most', [O('shoot', [customs, woods, gz, gz21, shore, res, labs])]),
    Q('home', [O('findItem', []), O('giveItem', []), O('skill', [])]), Q('opt', [O('visit', [customs], { optional: true }), O('giveItem', [])]),
  ], { any: 'active', most: 'active', home: 'active', opt: 'active' });
  assert.deepEqual(p.maps, []);
  assert.deepEqual(p.anywhere.map(q => [q.task.id, q.not]), [['any', []], ['most', ['FACTORY']]]);
  assert.deepEqual(p.atHome.map(q => q.task.id), ['home', 'opt']);
});

test('a step that names its map counts only there, whatever else tarkov.dev lists', () => {
  const p = plan([Q('ws', [O('visit', [customs, woods], { description: 'Locate the secret exfil on CUSTOMS' })]), Q('two', [O('visit', [customs, woods], { description: 'Look around on CUSTOMS or WOODS' })])], { ws: 'active', two: 'active' });
  assert.deepEqual(names(p), ['customs 2/2/2', 'woods 1/1/1']);
});

test('what to bring: keys once, planted items and markers added up, any-of items, flares, gear, the map\'s keycard', () => {
  const key = (id, name) => ({ id, name });
  const tasks = [
    Q('k1', [O('visit', [labs], { requiredKeys: [['black']] }), O('findQuestItem', [labs], { requiredKeys: [['black']] })], { neededKeys: [{ keys: [key('black', 'Black card'), key('arms', 'Arms key')], map: labs }] }),
    Q('k2', [O('visit', [labs], { requiredKeys: [['black', 'blue']] }), O('visit', [customs], { requiredKeys: [['dorm']] })], { neededKeys: [{ keys: [key('blue', 'Blue card')], map: labs }, { keys: [key('dorm', 'Dorm key')], map: customs }] }),
    Q('m1', [O('mark', [labs], { count: 1, markerItem: key('ms', 'MS2000') }), O('mark', [labs], { count: 1, markerItem: key('ms', 'MS2000') })]),
    Q('m2', [O('mark', [labs], { count: 1, markerItem: key('ms', 'MS2000') }), O('plantItem', [labs], { count: 3, items: [key('g1', 'Kite'), key('g2', 'Hawk')] }), O('plantItem', [labs], { count: 1, foundInRaid: true, items: [key('g1', 'Kite')] })]),
    Q('f', [O('useItem', [labs], { count: 1, useAny: [key('r1', 'Red flare'), key('r2', 'Red flare')] }), O('plantQuestItem', [labs], { count: 1, questItem: key('q', 'Sample') }), O('shoot', [labs], { weapons: { count: 1, names: ['AK'] } })]),
  ];
  const p = plan(tasks, Object.fromEntries(tasks.map(t => [t.id, 'active'])));
  const lab = p.maps[0];
  assert.equal(lab.key, 'the-lab');
  assert.deepEqual(lab.access.map(k => k.name), ['Access keycard']);
  assert.deepEqual(lab.keys.map(k => [k.name, k.quests]), [['Arms key', ['k1']], ['Black card', ['k1']], ['Black card or Blue card', ['k2']]]);
  assert.deepEqual(lab.items.map(i => [i.name, i.count, !!i.fir, !!i.quest, i.quests.join()]), [['Kite', 1, true, false, 'm2'], ['Kite or Hawk', 3, false, false, 'm2'], ['MS2000', 3, false, false, 'm1,m2'], ['Red flare', 1, false, false, 'f'], ['Sample', 1, false, true, 'f']]);
  assert.deepEqual(lab.gear.map(g => g.quest), ['f']);
  assert.deepEqual(p.maps[1].keys.map(k => k.name), ['Dorm key']);
});

test('a quest that exists for BEAR and for USEC counts once', () => {
  const pair = st => plan([Q('x1', [O('visit', [woods])], { name: 'Textile', factionName: 'BEAR' }), Q('x2', [O('visit', [woods])], { name: 'Textile', factionName: 'USEC' })], st, () => true);
  assert.equal(pair({}).maps[0].quests.length, 1);
  assert.equal(pair({ x2: 'active' }).maps[0].quests[0].task.id, 'x2');
  assert.deepEqual(pair({ x1: 'done' }).maps, []);
});

test('tarkov.dev\'s files: names for flares, weapons and gear, and the map\'s keycard', async () => {
  const files = {
    tasks: { tasks: { t: { id: 't', name: 't name', trader: 'tr', objectives: [{ id: 'o', type: 'shoot', maps: ['m'], usingWeapon: ['w1', 'w2'], usingWeaponMods: [['w1']], wearing: [[{ id: 'h', name: 'x' }]], notWearing: [], useAny: ['w1'] }] } } },
    maps: { maps: { m: { id: 'm', name: 'Lab', normalizedName: 'the-lab', accessKeys: ['card', 'nameless'] } } }, traders: { tr: { id: 'tr', name: 'Prapor' } },
    items_en: { 'w1 Name': 'AK', 'w2 Name': 'M4', 'h Name': 'Hat', 'card Name': 'Keycard' }, tasks_en: { 't name': 'Test' },
  };
  const fetchImpl = async url => { const f = url.split('/').pop(); return files[f] ? { ok: true, status: 200, json: async () => ({ data: files[f] }) } : { ok: false, status: 404, json: async () => ({}), text: async () => '' }; };
  const td = new TarkovDev({ cacheDir: require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'tf-plan-')), fetchImpl, log: { warn() {} } });
  const o = (await td.getTasks('pvp-season')).data[0].objectives[0];
  assert.deepEqual([o.weapons, o.weaponParts, o.wear, o.avoid, o.usingWeapon], [{ count: 2, names: ['AK', 'M4'], ids: ['w1', 'w2'] }, { count: 1, names: ['AK'], ids: ['w1'] }, { count: 1, names: ['Hat'], ids: ['h'] }, undefined, undefined]);
  assert.equal(o.useAny[0].name, 'AK');
  assert.deepEqual((await td.getMaps('pvp-season')).data[0].accessKeys, [{ id: 'card', name: 'Keycard' }]);
});
