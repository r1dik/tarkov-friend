'use strict';
// Which switches each extract asks for (the user, Dec 22: every Customs extract said to pull ZB-013's power switch).
const test = require('node:test');
const assert = require('node:assert');
const { extractSwitches } = require('../lib/tarkovdev');

const run = (extracts, switches) => extracts.map((e, i, all) => extractSwitches(e, all, switches));

test('one switch listed on every extract of a map is dropped from all of them', () => {
  const sw = [{ id: 's', name: 'ZB-013 Power Switch' }];
  const out = run(['Old Gas Station', 'Crossroads', 'Dorms V-Ex', 'ZB-1011', 'ZB-1013'].map(name => ({ name, switches: ['ZB-013 Power Switch'] })), sw);
  assert.deepEqual(out.map(e => e.switches), [undefined, undefined, undefined, undefined, undefined]);
});

test('a switch named after its extract goes on that extract only', () => {
  const sw = [{ name: 'D-2 Power Switch' }, { name: 'D-2 Door Switch' }, { name: 'Bunker Hermetic Door Power Switch' }, { name: 'Saferoom Exfil Switch' }];
  const out = run([{ name: 'D-2' }, { name: 'Bunker Hermetic Door' }, { name: 'Depot Hermetic Door' }, { name: 'Saferoom Exfil' }, { name: 'Cliff Descent' }], sw);
  assert.deepEqual(out.map(e => e.switches), [['D-2 Power Switch', 'D-2 Door Switch'], ['Bunker Hermetic Door Power Switch'], undefined, ['Saferoom Exfil Switch'], undefined]);
});

test('a list that differs between extracts is kept as tarkov.dev gives it', () => {
  const out = run([{ name: 'A', switches: ['Lever'] }, { name: 'B' }, { name: 'C' }], [{ name: 'Lever' }]);
  assert.deepEqual(out.map(e => e.switches), [['Lever'], undefined, undefined]);
});

test('Labs: the shared button list is dropped and each elevator gets its own buttons', () => {
  const names = ['Med Elevator Power Button', 'Med Elevator Call Button', 'Med Elevator Extract Button', 'Cargo Elevator Call Button', 'Cargo Elevator Power Button', 'Cargo Elevator Extract Button', 'Main Elevator Call Button', 'Hangar Gate Switch', 'Parking Gate Switch', 'Sewage Conduit Pump Button', 'Alarm Switch'];
  const shared = ['Med Elevator Extract Button', 'Med Elevator Call Button', 'Med Elevator Power Button'];
  const ex = ['Hangar Gate', 'Medical Block Elevator', 'Ventilation Shaft', 'Cargo Elevator', 'Main Elevator', 'Parking Gate', 'Sewage Conduit'].map(name => ({ name, switches: shared }));
  const out = Object.fromEntries(run(ex, names.map(name => ({ name }))).map(e => [e.name, e.switches]));
  assert.deepEqual(out['Cargo Elevator'], ['Cargo Elevator Call Button', 'Cargo Elevator Power Button', 'Cargo Elevator Extract Button']);
  assert.deepEqual(out['Hangar Gate'], ['Hangar Gate Switch']);
  assert.deepEqual(out['Sewage Conduit'], ['Sewage Conduit Pump Button']);
  assert.equal(out['Ventilation Shaft'], undefined);
  assert.deepEqual(out['Medical Block Elevator'], shared);
});
