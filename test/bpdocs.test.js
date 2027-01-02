'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { docTypes, docSeasons, docSpots, docReports, SEASONS } = require('../lib/bpdocs');

test('battle pass documents: types by id or name, spots per map', () => {
  const items = [
    { id: '6a31807f17005505b70d5827', name: 'Financial documents', shortName: 'Finances' },
    { id: 'x1', name: 'Test documentation', shortName: 'Test' },
    { id: 'x2', name: 'Document case', shortName: 'Docs' },
    { id: 'x3', name: 'Medical documents', shortName: 'Medical' },
  ];
  const types = docTypes(items);
  // Season 1's listed documents first; a known name with an id no season lists is a newer season's.
  assert.deepStrictEqual(types.map(t => t.name), ['Financial documents', 'Medical documents', 'Test documentation']);
  assert.deepStrictEqual(types.map(t => t.seasonName), ['Season 1', 'Newer season (not sorted yet)', 'Newer season (not sorted yet)']);
  const map = { looseLoot: [
    { position: { x: 1, y: 0, z: 2 }, items: ['6a31807f17005505b70d5827', 'bolts'] },
    { position: { x: 3, y: 0, z: 4 }, items: ['x1', 'x1', '6a31807f17005505b70d5827'] },
    { position: { x: 5, y: 0, z: 6 }, items: ['bolts'] },
  ] };
  const r = docSpots(map, types);
  assert.strictEqual(r.spots.length, 2);
  assert.deepStrictEqual(r.spots[1].ids, ['x1', '6a31807f17005505b70d5827']);
  assert.deepStrictEqual(Object.fromEntries(r.types.map(t => [t.shortName, t.here])), { Finances: 2, Medical: 0, Test: 1 });
  assert.deepStrictEqual(docSpots(undefined, types).spots, []);
});

test('season 2 documents are their own season, whatever tarkov.dev calls them, and classified ones belong to none', () => {
  const types = docTypes([
    { id: '6a31807f17005505b70d5827', name: 'Financial documents (Season 1)', shortName: 'Finances S1' },
    { id: '6aede7f3179ad57c2e08dc67', name: 'Financial documents (Season 2)', shortName: 'Finances S2' },
    { id: 'new', name: 'Medical documents (Season 3)', shortName: 'Medical S3' },
    { id: '6a3183258f113efdb7093622', name: 'Classified documents', shortName: 'Classified' },
    { id: '6aede7fbb7967b4f540fd89d', name: 'Briefcase with documents (Season 2)', shortName: 'Case' },
  ]);
  assert.deepStrictEqual(types.map(t => [t.name, t.season, t.seasonName]), [
    ['Financial documents', 1, 'Season 1'], ['Financial documents', 2, 'Season 2'], ['Medical documents', 3, 'Season 3'], ['Classified documents', null, 'Any season']]);
  const maps = [{ looseLoot: [{ items: ['6a31807f17005505b70d5827'] }, { items: ['x'] }] }, { looseLoot: [{ items: ['6a31807f17005505b70d5827'] }] }];
  assert.deepStrictEqual(docSeasons(maps, types).map(s => [s.season, s.spots]), [[1, 2], [2, 0], [3, 0]]);
});

test("season 2's reported spots show only until tarkov.dev has spots of its own", () => {
  const none = [{ season: 1, spots: 40 }, { season: 2, spots: 0 }];
  const f = docReports('factory', none);
  assert.strictEqual(f.spots.length, 10);
  assert.strictEqual(f.spots.filter(s => !s.sure).length, 2);
  assert.match(f.text, /Project documentation and Blueprints and technical documentation for this map\. The dashed boxes.*grey ones with a \?.*without a mark here: Blueprints/);
  assert.match(docReports('shoreline', none).text, /Test documentation and Technical documentation for this map\. No spots are marked/);
  assert.deepStrictEqual(docReports('shoreline', none).spots, []);
  assert.match(docReports('reserve', none).text, /this map\. The grey one with a \? comes from one player guide/);
  assert.deepStrictEqual(['customs', 'woods', 'lighthouse', 'reserve', 'ground-zero', 'factory', 'interchange', 'streets-of-tarkov'].map(m => docReports(m, none).spots.length), [2, 3, 2, 1, 7, 10, 1, 2]);
  assert.deepStrictEqual(docReports('ground-zero', none).spots, docReports('ground-zero-21', none).spots);
  assert.strictEqual(docReports('terminal', none).text, 'No player reports for this map yet.');
  assert.strictEqual(docReports('factory', [{ season: 1, spots: 40 }, { season: 2, spots: 3 }]), null);
  assert.strictEqual(docReports('factory', []), null);
});

test('every reported spot holds season 2 types its map can have, and sits on the floor its words say', () => {
  const none = [{ season: 1, spots: 40 }, { season: 2, spots: 0 }];
  // Factory's floors by height, as tarkov.dev gives them: tunnels, 1F, 2F, 3F.
  const floor = y => (y < -1 ? 'tunnels' : y < 3 ? '1F' : y < 6 ? '2F' : '3F');
  const want = [/^Main office/, '3F', /metal stairs/, '1F', /workshop by Gate 3/, '1F', /courtyard/, '1F', /dead body/, 'tunnels', /basement passage/, 'tunnels', /Gate 2/, '1F', /locked office/, '3F', /locked basement/, 'tunnels', /Camera Bunker/, 'tunnels'];
  const f = docReports('factory', none).spots;
  for (let i = 0; i < want.length; i += 2) {
    const s = f.find(x => want[i].test(x.where));
    assert.ok(s, `${want[i]} is marked`);
    assert.strictEqual(floor(s.position.y), want[i + 1], String(want[i]));
  }
  for (const m of ['factory', 'streets-of-tarkov', 'interchange', 'ground-zero', 'customs', 'woods', 'lighthouse', 'reserve']) {
    const r = docReports(m, none);
    for (const s of r.spots) {
      assert.ok(s.ids.length && s.ids.every(id => SEASONS[1].ids.includes(id) && r.ids.includes(id)), `${m}: ${s.where}`);
      assert.ok(typeof s.sure === 'boolean' && s.where && ['x', 'y', 'z'].every(k => Number.isFinite(s.position[k])));
    }
  }
});
