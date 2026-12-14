'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { splitEntries, LogStream } = require('../lib/logparse');
const { parseScreenshotName } = require('../lib/screens');
const logs = require('./fixtures/logs');

test('application log: mode, map and raid start', () => {
  const s = new LogStream();
  const evs = s.push(logs.app);
  assert.deepStrictEqual(evs.map(e => e.type), ['sessionMode', 'mapLoading', 'raidStart', 'raidLive']);
  assert.strictEqual(evs[0].mode, 'pvp-season');
  assert.strictEqual(evs[2].mapNameId, 'bigmap');
  assert.strictEqual(evs[2].raidId, 'AB12CD');
  assert.strictEqual(evs[2].online, true);
});

test('notifications log: quest started/finished, raid over, player chat ignored', () => {
  const evs = new LogStream().push(logs.notifications);
  assert.deepStrictEqual(evs.map(e => e.type + (e.status ? ':' + e.status : '')), ['task:started', 'task:finished', 'raidEnd']);
  assert.strictEqual(evs[1].taskId, '5967530a86f77462ba22226b');
  assert.strictEqual(evs[2].mapNameId, 'bigmap');
});

test('a JSON block split across two reads is held until complete', () => {
  const text = logs.notifications;
  const cut = text.indexOf('"templateId"', text.indexOf('successMessageText') - 80);
  const s = new LogStream();
  const first = s.push(text.slice(0, cut));
  assert.deepStrictEqual(first.map(e => e.status), ['started']);
  const second = s.push(text.slice(cut));
  assert.deepStrictEqual(second.map(e => e.type), ['task', 'raidEnd']);
});

test('a header line without its newline yet waits for the next read', () => {
  const line = `2026-12-14 21:01:02.123 -05:00|${logs.V}|Info|application|Session mode: Pve`;
  const s = new LogStream();
  assert.strictEqual(s.push(line.slice(0, 60)).length, 0);
  const evs = s.push(line.slice(60) + '\n');
  assert.strictEqual(evs[0].mode, 'pve');
});

test('handles a byte order mark and lines without a time zone', () => {
  const { entries } = splitEntries(`﻿2026-12-14 21:01:02.123|${logs.V}|Info|application|GameStarted:1 real:1\n`);
  assert.strictEqual(entries.length, 1);
  assert.strictEqual(entries[0].message, 'GameStarted:1 real:1');
});

test('screenshot name gives position and heading', () => {
  const p = parseScreenshotName('2026-12-14[21-07]_123.45, 2.10, -56.78_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png');
  assert.deepStrictEqual([p.x, p.y, p.z], [123.45, 2.1, -56.78]);
  assert.ok(Math.abs(p.yaw - 90) < 0.01, `yaw ${p.yaw}`);
  assert.strictEqual(parseScreenshotName('2026-12-14[21-07] (0).png'), null);
  assert.strictEqual(parseScreenshotName('holiday.png'), null);
});

test('prebuilt tasks and maps files become the GraphQL shape', () => {
  const { normalizeJsonTasks, tasksMapsFromJson, applyTranslations } = require('../lib/tarkovdev');
  const mapsFile = applyTranslations({
    data: { maps: { m1: { id: 'm1', name: 'm1 Name', normalizedName: 'ground-zero', nameId: 'Sandbox', raidDuration: 35, players: '9-10',
      extracts: [{ id: 'e1', name: 'ex_gz_1', faction: 'pmc', position: { x: 1, y: 2, z: 3 }, outline: [] }],
      transits: [{ id: '9', description: 'tr_1', map: 'm2', position: { x: 4, y: 5, z: 6 } }] } } },
    translations: ['$.data.maps.*.name', '$.data.maps.*.extracts[*].name'],
  }, { data: { 'm1 Name': 'Ground Zero', ex_gz_1: 'Emercom' } });
  const { maps, byId } = tasksMapsFromJson(mapsFile);
  assert.equal(maps[0].name, 'Ground Zero');
  assert.equal(maps[0].extracts[0].name, 'Emercom');
  assert.equal(maps[0].nameId, 'Sandbox');
  const tasksFile = applyTranslations({
    data: {
      tasks: { t1: { id: 't1', name: 't1 name', trader: 'tr1', map: 'm1', wikiLink: 'w', minPlayerLevel: 1, startMessageId: 's1',
        taskRequirements: [{ task: 't0', status: ['complete'] }],
        objectives: [
          { id: 'o1', description: 'o1', type: 'visit', optional: false, maps: ['m1'], zones: [{ id: 'z', map: 'm1', position: { x: 1, y: 2, z: 3 } }] },
          { id: 'o2', description: 'o2', type: 'giveItem', count: 3, maps: [], items: ['i1'] },
          { id: 'o3', description: 'o3', type: 'findQuestItem', maps: ['m1'], questItem: 'q1', possibleLocations: [{ map: 'm1', positions: [{ x: 0, y: 0, z: 0 }] }] },
        ] } },
      questItems: { q1: { id: 'q1', name: 'q1 Name', shortName: 'q1 ShortName' } },
    },
    translations: ['$.data.tasks.*.name', '$.data.tasks.*.objectives[*].description', '$.data.questItems.*.name'],
  }, { data: { 't1 name': 'First in Line', o1: 'Visit the medical area', o2: 'Hand over items', o3: 'Find the package', 'q1 Name': 'Package' } });
  const traders = { tr1: { id: 'tr1', name: 'Therapist', normalizedName: 'therapist' } };
  const [t] = normalizeJsonTasks(tasksFile, byId, traders, { 'i1 Name': 'Salewa first aid kit', 'i1 ShortName': 'Salewa' });
  assert.equal(t.name, 'First in Line');
  assert.deepEqual(t.trader, { id: 'tr1', name: 'Therapist', normalizedName: 'therapist' });
  assert.equal(t.map.normalizedName, 'ground-zero');
  assert.equal(t.startMessageId, 's1');
  assert.deepEqual(t.taskRequirements[0].task, { id: 't0' });
  assert.equal(t.objectives[0].description, 'Visit the medical area');
  assert.equal(t.objectives[0].zones[0].map.normalizedName, 'ground-zero');
  assert.equal(t.objectives[0].maps[0].name, 'Ground Zero');
  assert.equal(t.objectives[1].items[0].shortName, 'Salewa');
  assert.equal(t.objectives[2].questItem.name, 'Package');
  assert.equal(t.objectives[2].possibleLocations[0].map.normalizedName, 'ground-zero');
});
