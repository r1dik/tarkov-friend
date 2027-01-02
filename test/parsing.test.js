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
  const all = new LogStream().push(logs.notifications);
  assert.ok(all.filter(e => e.type === 'chat').length >= 2, 'chat notifications counted');
  const evs = all.filter(e => e.type !== 'chat');
  assert.deepStrictEqual(evs.map(e => e.type + (e.status ? ':' + e.status : '')), ['task:started', 'task:finished', 'raidEnd']);
  assert.strictEqual(evs[1].taskId, '5967530a86f77462ba22226b');
  assert.strictEqual(evs[2].mapNameId, 'bigmap');
});

test('a JSON block split across two reads is held until complete', () => {
  const text = logs.notifications;
  const cut = text.indexOf('"templateId"', text.indexOf('successMessageText') - 80);
  const s = new LogStream();
  const first = s.push(text.slice(0, cut)).filter(e => e.type !== 'chat');
  assert.deepStrictEqual(first.map(e => e.status), ['started']);
  const second = s.push(text.slice(cut)).filter(e => e.type !== 'chat');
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

test('map data: bosses, doors, switches, loot spots and PMC spawns', () => {
  const { tasksMapsFromJson, normalizeMap } = require('../lib/tarkovdev');
  const data = {
    mobs: { bossSanitar: { id: 'bossSanitar', name: 'bossSanitar', imagePortraitLink: 'https://assets.tarkov.dev/sanitar-portrait.png' }, followerSanitar: { id: 'followerSanitar', name: 'followerSanitar' } },
    lootContainers: { s1: { id: 's1', name: 's1 Name', normalizedName: 'safe' }, w1: { id: 'w1', name: 'w1 Name', normalizedName: 'weapon-box' }, j1: { id: 'j1', name: 'j1 Name', normalizedName: 'jacket' } },
    maps: { m1: { id: 'm1', name: 'Shoreline', normalizedName: 'shoreline',
      bosses: [{ mob: 'bossSanitar', spawnChance: 0.6, escorts: [{ mob: 'followerSanitar', amount: [{ chance: 0.2, count: 2 }, { chance: 0.8, count: 4 }] }],
        spawnLocations: [{ name: 'ZonePort', chance: 0.5, spawnKey: 'ZonePort', positions: [] }, { name: 'ZoneGreenHouses', chance: 0.5, spawnKey: 'ZoneGreenHouses', positions: [{ x: 1, y: 2, z: 3 }] }] }],
      spawns: [{ zoneName: 'ZonePort', sides: ['scav'], categories: ['bot', 'boss'], position: { x: 9, y: 0, z: 9 } }, { zoneName: 'ZoneA', sides: ['pmc'], categories: ['player'], position: { x: 5, y: 0, z: 5 } }, { zoneName: 'ZoneB', sides: ['scav'], categories: ['player', 'bot'], position: { x: 6, y: 0, z: 6 } }],
      locks: [{ id: 'l1', lockType: 'door', key: 'k1', needsPower: false, position: { x: 1, y: 1, z: 1 } }],
      switches: [{ id: 'sw', name: 'switch_custom_lever', switchType: 'Open', position: { x: 2, y: 2, z: 2 } }, { id: 'lev', name: 'Bunker lever', switchType: 'Open', position: { x: 3, y: 2, z: 2 } }],
      lootContainers: [{ lootContainer: 's1', position: { x: 3, y: 3, z: 3 } }, { lootContainer: 'w1', position: { x: 4, y: 4, z: 4 } }, { lootContainer: 'j1', position: { x: 5, y: 5, z: 5 } }],
      extracts: [{ id: 'e1', name: 'Car', faction: 'pmc', switch: 'sw', transferItem: { item: 'rub', count: 7000 }, position: { x: 1, y: 0, z: 1 } },
        { id: 'e2', name: 'Bunker', faction: 'shared', switches: ['lev'], position: { x: 2, y: 0, z: 2 } }],
    } },
  };
  const dict = { 'rub Name': 'Roubles', bossSanitar: 'Sanitar', followerSanitar: 'Sanitar guard', 'k1 Name': 'Health Resort west wing room 301 key', 'k1 ShortName': 'W301', 's1 Name': 'Safe', 'j1 Name': 'Jacket' };
  const m = tasksMapsFromJson(data, dict).maps[0];
  assert.equal(m.bosses[0].name, 'Sanitar');
  assert.equal(m.bosses[0].image, 'https://assets.tarkov.dev/sanitar-portrait.png');
  assert.deepEqual(m.bosses[0].locations.map(l => l.positions.length), [1, 1]); // the empty zone falls back to its spawn point
  assert.deepEqual(m.bosses[0].escorts, [{ name: 'Sanitar guard', min: 2, max: 4 }]);
  assert.equal(m.locks[0].keyName, 'Health Resort west wing room 301 key');
  assert.equal(m.locks[0].keyShort, 'W301');
  assert.equal(m.switches[0].name, null);
  assert.deepEqual(m.loot.map(l => l.name), ['Safe', 'Jacket']);
  assert.deepEqual(m.pmcSpawns.map(s => s.zone), ['ZoneA']);
  assert.deepEqual(m.extracts[0].pay, { id: 'rub', count: 7000, name: 'Roubles', shortName: null });
  assert.equal(m.extracts[0].switches, undefined); // its switch has no name worth showing
  assert.deepEqual(m.extracts[1].switches, ['Bunker lever']);
  // GraphQL shape
  const g = normalizeMap({ id: 'm1', name: 'Shoreline', normalizedName: 'shoreline',
    bosses: [{ boss: { name: 'Sanitar', normalizedName: 'sanitar', imagePortraitLink: null }, spawnChance: 0.6, spawnLocations: [{ spawnKey: 'ZonePort', name: 'Port', chance: 1 }], escorts: [] }],
    spawns: [{ zoneName: 'ZonePort', sides: ['scav'], categories: ['boss'], position: { x: 9, y: 0, z: 9 } }],
    locks: [{ lockType: 'door', key: { id: 'k1', name: 'Key', shortName: 'K' }, position: { x: 1, y: 1, z: 1 } }],
    lootContainers: [{ lootContainer: { id: 's1', name: 'Safe', normalizedName: 'safe' }, position: { x: 3, y: 3, z: 3 } }] });
  assert.equal(g.bosses[0].name, 'Sanitar');
  assert.equal(g.bosses[0].locations[0].positions.length, 1);
  assert.equal(g.locks[0].keyShort, 'K');
  assert.equal(g.loot[0].name, 'Safe');
});

test('filing cabinets: the drawers of one are one spot, and so is a row of them', () => {
  const { normalizeMap } = require('../lib/tarkovdev');
  const drawer = (x, y, z) => ({ lootContainer: { id: 'd', name: 'Drawer', normalizedName: 'drawer' }, position: { x, y, z } });
  const four = (x, y, z) => [1, 2, 3, 4].map(() => drawer(x, y, z));
  const m = normalizeMap({ id: 'm', name: 'Reserve', normalizedName: 'reserve', lootContainers: [
    ...four(10, 1, 10), ...four(11.2, 1, 10), ...four(10.6, 1, 10), // three in a row, listed out of order
    ...four(10.6, 4, 10), // the floor above
    ...four(30, 1, 10), drawer(40, 1, 10), // alone, and one with a single drawer
    { lootContainer: { id: 's', name: 'Safe', normalizedName: 'safe' }, position: { x: 10, y: 1, z: 10 } },
    { lootContainer: { id: 't', name: 'Toolbox', normalizedName: 'toolbox' }, position: { x: 1, y: 1, z: 1 } }] });
  assert.deepEqual(m.loot.map(l => [l.kind, l.name, l.cabinets, l.drawers, l.position]), [
    ['safe', 'Safe', undefined, undefined, { x: 10, y: 1, z: 10 }],
    ['filing-cabinet', 'Filing cabinet', 3, 12, { x: 10.6, y: 1, z: 10 }],
    ['filing-cabinet', 'Filing cabinet', 1, 4, { x: 10.6, y: 4, z: 10 }],
    ['filing-cabinet', 'Filing cabinet', 1, 4, { x: 30, y: 1, z: 10 }],
    ['filing-cabinet', 'Filing cabinet', 1, 1, { x: 40, y: 1, z: 10 }]]);
});

test('Steam library folders are read from libraryfolders.vdf', () => {
  const { parseLibraryFolders } = require('../lib/watchers');
  const vdf = '"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"C:\\\\Program Files (x86)\\\\Steam"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"H:\\\\SteamLibrary"\n\t}\n}\n';
  assert.deepStrictEqual(parseLibraryFolders(vdf), ['C:\\Program Files (x86)\\Steam', 'H:\\SteamLibrary']);
});

test('the echo line the game writes after each chat notification is not counted as unreadable', () => {
  const { eventsFromEntry } = require('../lib/logparse');
  const V = '1.3.5.1.49322';
  const text = `2026-12-18 03:10:00.000 -05:00|${V}|Info|push-notifications|Got notification | ChatMessageReceived\r\n{"type":"new_message","message":{"type":10,"templateId":"5d25e4b786f77408251c4bfc description","dt":1}}\r\n`
    + `2026-12-18 03:10:00.001 -05:00|${V}|Info|push-notifications|NotificationMessageProcessor.ProcessMessage | Received notification: Type: ChatMessageReceived, Time: 0, Duration: Default, ShowNotification: False\r\n`;
  const { entries } = splitEntries(text, { final: true });
  const evs = entries.flatMap(e => eventsFromEntry(e));
  const chats = evs.filter(e => e.type === 'chat');
  assert.strictEqual(chats.length, 1);
  assert.strictEqual(chats[0].readable, true);
  assert.strictEqual(evs.filter(e => e.type === 'task').length, 1);
});
