'use strict';
// Battle pass (TerraGroup) documents: the document items the battle pass asks for, and where
// tarkov.dev's open map data says they can spawn as loose loot. Ids are the game's own item ids.
// Season 1's documents (Dec 2026).
const SEASON_1 = [
  '6a317b9692cfdcddcb02a58e', // PMC personnel files
  '6a31807f17005505b70d5827', // Financial documents
  '6a3181f178450ec91c0ea1aa', // Project documentation
  '6a31824878450ec91c0ea1ae', // Blueprints and technical documentation
  '6a31828557705071410ca00e', // Test documentation
  '6a3182b72fd891345e047eef', // User documentation
  '6a3182dc6cd8de21cf0a3a7d', // Medical documents
  '6a31830dde69ceafd805afa0', // Technical documentation
];
// Season 2's, the same eight kinds under new ids, as tarkov.dev listed them on Dec 26 2026.
const SEASON_2 = [
  '6aede7f459cabf487f9259ad', // PMC personnel files
  '6aede7f3179ad57c2e08dc67', // Financial documents
  '6aede7f52510c33996f99bd6', // Project documentation
  '6aede7f6c40bc141ae6e05f8', // Blueprints and technical documentation
  '6aede7f7493dd60fdd6aec84', // Test documentation
  '6aede7f80d6d8715ffecbd7d', // User documentation
  '6aede7f95a386fe500765966', // Medical documents
  '6aede7fa93dc8cb89cdfb5df', // Technical documentation
];
// What a season's whole battle pass takes: every reward on every page. Not the developer's own number; for season 2
// three player sites give the same number (Jan 1 2027: tarkov-changes.com and outputlag.com, whose page sums add up to
// it, and tarkovkit.com). Each reward costs everyone the same number of documents, but which types it takes differs
// from player to player, so there is no total per type.
const PASS = { 2: { documents: 499, rewards: 50, pages: 11 } };
// Stands in for any document of any pass; comes from the Expansion Hub, never from a raid.
const ANY_SEASON = ['6a3183258f113efdb7093622']; // Classified documents
const SEASONS = [
  { season: 1, name: 'Season 1', ids: SEASON_1 },
  { season: 2, name: 'Season 2', ids: SEASON_2 },
];
const DOC_IDS = [...SEASONS.flatMap(s => s.ids), ...ANY_SEASON];
const seasonOf = id => SEASONS.find(s => s.ids.includes(id)) || null;
// A later season adds new document items with new ids. tarkov.dev puts the season in their names, "(Season 3)".
const DOC_NAME = /^(pmc personnel files|(financial|medical|classified) documents|(project|test|user|technical) documentation|blueprints and technical documentation)(?: \(season (\d+)\))?$/i;

function docTypes(items) {
  const list = Array.isArray(items) ? items : Object.values(items || {});
  return list.filter(i => i && (DOC_IDS.includes(i.id) || DOC_NAME.test(i.name || '')))
    .map(i => {
      const any = ANY_SEASON.includes(i.id);
      const season = seasonOf(i.id)?.season ?? (Number(DOC_NAME.exec(i.name || '')?.[4]) || null);
      return { id: i.id, name: String(i.name || '').replace(/ \(season \d+\)$/i, ''), shortName: i.shortName || i.name, season: any ? null : season,
        seasonName: any ? 'Any season' : season ? `Season ${season}` : 'Newer season (not sorted yet)' };
    })
    .sort((a, b) => (a.season ?? 99) - (b.season ?? 99) || a.name.localeCompare(b.name));
}

// The battle pass seasons there are documents for, oldest first, each with how many spots all maps have for it.
function docSeasons(maps, types) {
  const season = new Map(types.filter(t => t.season).map(t => [t.id, t.season]));
  const spots = {};
  for (const m of maps || []) for (const s of m.looseLoot || []) for (const n of new Set(s.items.map(id => season.get(id)).filter(Boolean))) spots[n] = (spots[n] || 0) + 1;
  return [...new Set(season.values())].sort((a, b) => a - b).map(n => ({ season: n, name: `Season ${n}`, spots: spots[n] || 0 }));
}

// spots: one entry per loose loot spot that can hold at least one document type.
function docSpots(map, types) {
  const ids = new Set(types.map(t => t.id));
  const spots = [];
  const count = {};
  for (const s of map?.looseLoot || []) {
    const here = [...new Set(s.items.filter(id => ids.has(id)))];
    if (!here.length) continue;
    spots.push({ position: s.position, ids: here });
    for (const id of here) count[id] = (count[id] || 0) + 1;
  }
  return { types: types.map(t => ({ ...t, here: count[t.id] || 0 })), spots };
}

// Where players say season 2's documents were found (Dec 26 to 28 2026), until tarkov.dev has spots of its own: one
// written guide, checked against a second, player-made list with its own in-game pictures. Which room it is comes
// from those; the point in it is the furniture tarkov.dev already knows there, so a mark is the place, not the exact
// shelf. sure: players have found one there this season. Not sure: the guide only says there should be one, or (found)
// it says players found one and nobody else has it. That guide grew to 36 spots on Dec 28; loose: the ones whose place it
// describes but that can't be put on the map within some 20 metres.
// Season 1's spots are never used as season 2's, whatever a page calls them.
const [PMC, FINANCIAL, PROJECT, BLUEPRINTS, TEST, USER, MEDICAL, TECHNICAL] = SEASON_2;
const at = (x, y, z) => ({ x, y, z });
const GROUND_ZERO = { ids: [USER, MEDICAL], spots: [
  { ids: [MEDICAL], sure: true, position: at(20.7, 24.9, 68.5), where: 'The café outside the TerraGroup building, on a chair. One guide also has them on its counter, beside the red toaster.' },
  { ids: [USER, MEDICAL], sure: false, found: true, position: at(40.4, 31.7, 140.7), where: 'TarBank upstairs: on the row of dark armchairs beside the white one.' },
  { ids: [USER, MEDICAL], sure: false, found: true, position: at(56.6, 32.3, 130.6), where: 'TarBank upstairs: on the table with the heavy machine gun, inside the sandbags.' },
  { ids: [USER, MEDICAL], sure: false, found: true, position: at(61, 31.9, 145.8), where: 'TarBank\'s open office upstairs: under the desks and on the low white cabinet. Also look on the cart with yellow handles in the hallway on this floor.' },
  { ids: [USER], sure: false, found: true, position: at(56, 24.2, 164), where: 'TarBank\'s lobby downstairs, near the cash booth: on the low stone table between the glass gates.' },
  { ids: [USER, MEDICAL], sure: false, found: true, position: at(-13, 30.8, 54), where: 'TerraGroup\'s offices upstairs: User documentation on the desk with a screen and a small fan, Medical documents on the white desk beside the printer.' },
  { ids: [USER], sure: false, found: true, position: at(107, 14, 51), where: 'The underground parking\'s utility room: on the table with the blue UN cloth and on the floor by the ladder. Needs the Underground parking utility room key.' },
], loose: ['the orange sofa in the restaurant', 'the window seats and the gray armchair in the coffee bar'] };
const REPORTED = {
  season: 2,
  // ids: the types the game's battle pass screen lists for each map.
  maps: {
    customs: { ids: [FINANCIAL, PROJECT], spots: [
      { ids: [FINANCIAL, PROJECT], sure: false, position: at(80, 5.5, -157), where: 'Crackhouse, second floor: between the books on the shelf.' },
      { ids: [FINANCIAL, PROJECT], sure: false, position: at(-202.8, 7.4, -103), where: 'The Tarcone director\'s office at Big Red: beside the desk drawers. Needs the Tarcone Director\'s office key.' },
    ] },
    reserve: { ids: [PMC, PROJECT], spots: [
      { ids: [PMC], sure: false, position: at(157, -4.9, -150), where: 'The train depot, where Glukhar can spawn. The guide names no exact place in it.' },
    ] },
    lighthouse: { ids: [PMC, TECHNICAL], spots: [
      { ids: [TECHNICAL], sure: false, found: true, position: at(-250, 12, 432), where: 'The tunnel at Southern Road: in the green crate behind the barrels. The mark is beside the extract so both can be read.' },
      { ids: [PMC, TECHNICAL], sure: false, position: at(118, 12, -903), where: 'The UN post at the northern checkpoint, by UN Checkpoint North. The mark is some 80 metres south of it so it can be read.' },
    ] },
    woods: { ids: [TEST, TECHNICAL], spots: [
      { ids: [TECHNICAL], sure: false, found: true, position: at(-505, 17, -380), where: 'The two-story house near Shatun\'s hideout: upstairs, on the floor below the bookshelf.' },
      { ids: [TECHNICAL, TEST], sure: false, position: at(290, 23.5, -475), where: 'USEC Camp. The guide names no exact place in it.' },
      { ids: [TEST], sure: false, position: at(-254, 11, -30), where: 'The crashed helicopter: the cardboard boxes beside it.' },
    ] },
    shoreline: { ids: [TEST, TECHNICAL] }, icebreaker: { ids: [PMC, TEST] },
    'the-lab': { ids: [USER, MEDICAL] }, 'the-labyrinth': { ids: [BLUEPRINTS, MEDICAL] }, 'end-of-the-line': { ids: [FINANCIAL, USER, TECHNICAL] },
    'ground-zero': GROUND_ZERO, 'ground-zero-21': GROUND_ZERO,
    interchange: { ids: [FINANCIAL, BLUEPRINTS], spots: [
      { ids: [FINANCIAL], sure: true, position: at(-138, 23, 233), where: 'The UN camp on the way to the old Emercom checkpoint: in the tent, on the bunk bed beside the folded mattress. Blueprints should be possible there too. This mark can be 20 metres off.' },
    ], loose: ['the UN post south of Railway Exfil, at the end of the road'] },
    factory: { ids: [PROJECT, BLUEPRINTS], spots: [
      { ids: [PROJECT, BLUEPRINTS], sure: true, position: at(12.6, 8.3, 39.2), where: 'Main office: on the desk and in its open drawers.' },
      { ids: [PROJECT, BLUEPRINTS], sure: true, position: at(32.2, 0.8, 17.5), where: 'The small room with the metal stairs that go up to 3F: in the open cabinet beside the couch.' },
      { ids: [PROJECT, BLUEPRINTS], sure: true, position: at(55, 1.2, 23.3), where: 'The workshop by Gate 3: on the bench with the orange helmets, and on the shelf above it.' },
      { ids: [PROJECT, BLUEPRINTS], sure: true, position: at(13.3, 1.3, 40.7), where: 'The office you get into from the courtyard: on the desk with the lamp, and in the gap beside the filing cabinet.' },
      { ids: [PROJECT, BLUEPRINTS], sure: true, position: at(19.5, -2.5, -22.2), where: 'Down the ramp by the blue tank: between the legs of the dead body.' },
      { ids: [PROJECT, BLUEPRINTS], sure: true, position: at(-1.3, -2.5, 49), where: 'The basement passage toward Gate 0: on the pallet with the wooden crates. This is the best match for the crate players describe.' },
      { ids: [PROJECT, BLUEPRINTS], sure: true, position: at(31, 0.6, -35.2), where: 'The medical rooms by Gate 2: kitchen, hallway and locker room. Check them all.' },
      { ids: [PROJECT], sure: true, position: at(28.8, 8.8, 37), where: 'The locked office, in the small table\'s drawer. Needs the Factory emergency exit key. Blueprints should be possible there too.' },
      { ids: [PROJECT], sure: false, found: true, position: at(-13.5, -1.6, 41), where: 'The basement by the Camera Bunker Door: in the cardboard box beside the pallet.' },
      { ids: [PROJECT, BLUEPRINTS], sure: false, position: at(-20, -1.9, 47.8), where: 'The locked basement room. Needs the TerraGroup storage room keycard.' },
    ], loose: ['Blueprints on the green crates in a shipping container on the ground floor', 'Blueprints on the floor of the small tiled kitchen', 'Blueprints on the sandbags by the wire fence in the yard'] },
    'streets-of-tarkov': { ids: [FINANCIAL, USER], spots: [
      { ids: [FINANCIAL, USER], sure: true, position: at(-208.2, 4.3, 295.5), where: 'Relaxation room, on the leather armchairs. Its key opens the door marked here.' },
      { ids: [USER], sure: false, position: at(213.1, -0.7, -80), where: 'Around the UN Expo Checkpoint extract. The mark is beside the extract\'s name so both can be read.' },
    ] },
  },
};
const DOC_WORD = { [PMC]: 'PMC personnel files', [FINANCIAL]: 'Financial documents', [PROJECT]: 'Project documentation', [BLUEPRINTS]: 'Blueprints and technical documentation',
  [TEST]: 'Test documentation', [USER]: 'User documentation', [MEDICAL]: 'Medical documents', [TECHNICAL]: 'Technical documentation' };
const andList = w => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`);
function docReports(map, seasons) {
  const r = REPORTED.maps[map];
  if (seasons.find(s => s.season === REPORTED.season)?.spots !== 0) return null;
  if (!r) return { season: REPORTED.season, ids: [], spots: [], text: 'No player reports for this map yet.' };
  const spots = r.spots || [], less = spots.filter(s => !s.sure).length, grey = `grey ${less > 1 ? 'ones' : 'one'} with a ? ${less > 1 ? 'come' : 'comes'} from one player guide, not confirmed`;
  const marks = (!spots.length ? 'No spots are marked for it yet. One guide expects them in the new UN camps and the rooms closed off with UN tape.'
    : `${less < spots.length ? `The dashed boxes are places players found them this season${less ? `, and the ${grey}` : ''}` : `The ${grey}`}. The marks are approximate.`)
    + (r.loose ? ` The guide also names, without a mark here: ${r.loose.join('; ')}.` : '');
  return { season: REPORTED.season, ids: r.ids, spots, text: `The battle pass lists ${andList(r.ids.map(id => DOC_WORD[id]))} for this map. ${marks}` };
}

module.exports = { DOC_IDS, SEASONS, PASS, docTypes, docSeasons, docSpots, docReports };
