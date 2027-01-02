'use strict';
// What each extract asks of you (the user, Dec 27 2026), on the map and in the lists.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const pub = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');

const MINS = { customs: 35, woods: 35, shoreline: 45, interchange: 40, reserve: 40, lighthouse: 40 };
function page(mode = 'pvp-season', season = 2, mins = MINS) {
  const fixes = pub('app.js').match(/^const EXTRACT_FIXES = [\s\S]*?^ {2}interchange: .*\n/m)[0];
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(`const esc = s => String(s ?? '').replace(/</g, '&lt;'); const app = { mode: '${mode}', season: ${season ? `{ number: ${season} }` : 'null'}, viewMap: 'customs' };\nconst apiMapFor = v => ({ raidDuration: ${JSON.stringify(mins)}[v] });\n${fixes}\n${pub('season2.js').replace("'use strict';", '')}\n${pub('extractneeds.js').replace("'use strict';", '')}`, ctx);
  const run = (view, e, code) => JSON.parse(vm.runInContext(`app.viewMap = '${view}'; JSON.stringify(((n) => ${code})(extractNeeds(${JSON.stringify(e)})))`, ctx));
  return { opensAt: (view, name) => run(view, { name, faction: 'pmc' }, 'n.map(x => x.opensAt).filter(Boolean)'), chips: (view, name, more = {}) => run(view, { name, faction: 'pmc', ...more }, 'needChips(n)'), text: (view, name, more = {}) => run(view, { name, faction: 'pmc', ...more }, 'n.map(needText)'),
    html: (view, name, more = {}) => run(view, { name, faction: 'pmc', ...more }, 'needChipsHtml(n)'), more: (view, name, more = {}) => run(view, { name, faction: 'pmc', ...more }, 'needRemarks(n)') };
}

test('the three the user named: Paracord, a GPS for Path to Lighthouse, Intellect 7 for Tunnel, none of them in doubt', () => {
  const p = page();
  assert.deepEqual(p.chips('shoreline', "Climber's Trail"), ['Red Rebel + Paracord', 'No armor vest']);
  assert.deepEqual(p.chips('shoreline', 'Path to Lighthouse'), ['GPS']);
  assert.deepEqual(p.chips('shoreline', 'Tunnel'), ['Intellect 7']);
});

test('Woods, from the user (Dec 28 2026): a GPS for Outskirts and Endurance 8 for Village Ford, on the season character', () => {
  const p = page();
  assert.deepEqual(p.chips('woods', 'Outskirts'), ['GPS']);
  assert.deepEqual(p.chips('woods', 'Village Ford', { code: 'woods_swimmer_exit' }), ['Endurance 8']);
  assert.deepEqual(p.text('woods', 'Village Ford'), ['Your Endurance skill has to be level 8.']);
  assert.deepEqual(page('regular').chips('woods', 'Outskirts'), []);
});

test('gear rules hold in every mode, the season\'s only for the season character in season 2', () => {
  for (const p of [page('regular'), page('pve'), page('pvp-season', 3)]) {
    assert.deepEqual(p.chips('shoreline', "Climber's Trail"), ['Red Rebel + Paracord', 'No armor vest']);
    assert.deepEqual(p.chips('reserve', 'Sewer Manhole', { faction: 'shared' }), ['No backpack']);
    assert.deepEqual(p.chips('shoreline', 'Tunnel'), []);
    assert.deepEqual(p.chips('shoreline', 'Path to Lighthouse'), []);
    assert.deepEqual(p.chips('customs', 'Trailer Park'), []);
  }
  assert.deepEqual(page('regular').chips('woods', 'Village Ford', { code: 'woods_swimmer_exit' }), ['?']);
});

test('ZB-016 opens at 20 minutes left (the user, Dec 27 2026), on the season character; the countdown gets the same time', () => {
  const p = page();
  assert.deepEqual(p.chips('woods', 'ZB-016'), ['Green flare lit', 'At 20 min left']);
  assert.ok(p.text('woods', 'ZB-016').includes('Opens when the raid timer says 20:00.'));
  assert.deepEqual(p.opensAt('woods', 'ZB-016'), [15]);
  assert.deepEqual(p.chips('shoreline', 'Pier Boat'), ['Green flare lit?', 'Opens later?']);
  assert.deepEqual(p.opensAt('customs', 'Railroad to Reserve'), [10]);
  assert.deepEqual(page('regular').chips('woods', 'ZB-016'), ['Green flare lit']);
  // A map whose raid length isn't known: his time stands, the others say minutes in, and no countdown is guessed.
  const q = page('pvp-season', 2, {});
  assert.deepEqual(q.chips('woods', 'ZB-016'), ['Green flare lit', 'At 20 min left']);
  assert.deepEqual(q.opensAt('woods', 'ZB-016'), []);
  assert.deepEqual(q.chips('interchange', 'Railway Exfil'), ['15 min in?']);
});

test('what only one guide says has a question mark, and says so in words', () => {
  const p = page();
  assert.deepEqual(p.chips('customs', 'Railroad to Reserve'), ['Solo only?', 'At 25 min left']);
  assert.deepEqual(p.text('customs', 'Railroad to Reserve'), ['Players report: solo players only', 'Opens when the raid timer says 25:00.']);
  assert.deepEqual(p.chips('interchange', 'Railway Exfil'), ['At 25 min left?']);
  assert.deepEqual(p.chips('interchange', 'Roadside Pipeline', { faction: 'shared' }), ['No backpack', 'Solo only?']);
  assert.match(p.html('interchange', 'Roadside Pipeline', { faction: 'shared' }), /<b>No backpack<\/b> <b class="unsure">Solo only\?<\/b>/);
  assert.deepEqual(p.chips('interchange', 'Exit to Railway'), ['?']);
});

test('money, switches, flares and co-op, from tarkov.dev and the extract\'s own name', () => {
  const p = page();
  assert.deepEqual(p.chips('customs', 'UN Dorms V-Ex', { pay: { id: '569668774bdc2da2298b4568', count: 150 } }), ['€150', 'Neutral with UN']);
  assert.deepEqual(p.chips('lighthouse', 'UN Road to Reserve V-Ex'), ['Euros', 'Neutral with UN']);
  assert.deepEqual(p.chips('customs', "Smugglers' Boat", { pay: { id: 'x', count: 1, name: 'Note with code word Voron' } }), ['Voron note']);
  assert.deepEqual(p.text('customs', "Smugglers' Boat", { pay: { id: 'x', count: 1, name: 'Note with code word Voron' } }), ['Hand over Note with code word Voron']);
  assert.deepEqual(p.chips('reserve', 'Armored Train', { faction: 'shared' }), ['At 16-12 min left']);
  assert.deepEqual(p.chips('customs', 'ZB-1013'), ['Power on', 'ZB-1013 key']);
  assert.match(p.more('customs', 'ZB-1013'), /^Pull first: ZB-013 Power Switch$/);
  assert.deepEqual(p.chips('customs', 'Railroad Passage (Flare)'), ['Fire green flare']);
  assert.deepEqual(p.chips('customs', 'Boiler Room Basement (Co-op)', { faction: 'shared' }), ['PMC + Scav']);
  assert.deepEqual(p.chips('interchange', 'Saferoom Exfil', { switches: ['Saferoom Exfil Switch'] }), ['Power on', '#11SR keycard']);
});

test('a mark for two extracts in one place says which of them a rule is for; Scav extracts have none; 21+ has Ground Zero\'s', () => {
  const p = page();
  assert.deepEqual(p.text('lighthouse', 'Path to Shoreline / Passage to Shoreline', { names: ['Path to Shoreline', 'Passage to Shoreline'] }), ['Passage to Shoreline: players report: go with no backpack on']);
  assert.deepEqual(p.chips('customs', 'Trailer Park', { faction: 'scav' }), []);
  assert.deepEqual(p.chips('customs', 'Old Gas Station', { faction: 'scav' }), []);
  assert.deepEqual(p.chips('ground-zero-21', 'Nakatani Basement Stairs', { faction: 'shared' }), ['Endurance 5?']);
});

test('every rule has words, and short ones stay short enough for the map', () => {
  const { EXTRACT_NEEDS, SEASON_NEEDS } = require('../public/extractneeds.js');
  for (const table of [EXTRACT_NEEDS, SEASON_NEEDS]) for (const [map, list] of Object.entries(table)) for (const [name, rules] of Object.entries(list)) {
    assert.equal(name, name.toLowerCase(), name);
    for (const r of rules) { assert.ok(r.text.length > 5, `${map} ${name}`); assert.ok(r.short === null || r.short.length <= 22, `${map} ${name}: ${r.short}`); }
  }
});
