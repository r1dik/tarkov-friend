'use strict';
// Battle pass (TerraGroup) documents: the document items the battle pass asks for, and where
// tarkov.dev's open map data says they can spawn as loose loot. Ids are the game's own item ids.
// Season 1's documents (Dec 2026). Season 2's go in SEASONS once they're known (the user, Dec 22: add them
// when we learn about them); until then nothing is guessed for it.
const SEASON_1 = [
  '6a317b9692cfdcddcb02a58e', // PMC personnel files
  '6a31807f17005505b70d5827', // Financial documents
  '6a3181f178450ec91c0ea1aa', // Project documentation
  '6a31824878450ec91c0ea1ae', // Blueprints and technical documentation
  '6a31828557705071410ca00e', // Test documentation
  '6a3182b72fd891345e047eef', // User documentation
  '6a3182dc6cd8de21cf0a3a7d', // Medical documents
  '6a31830dde69ceafd805afa0', // Technical documentation
  '6a3183258f113efdb7093622', // Classified documents
];
const SEASONS = [
  { season: 1, name: 'Season 1', ids: SEASON_1 },
  // { season: 2, name: 'Season 2', ids: [...] },  // add when season 2's documents are known
];
const DOC_IDS = SEASONS.flatMap(s => s.ids);
const seasonOf = id => SEASONS.find(s => s.ids.includes(id)) || null;
// A later season may add new document items with new ids; these names catch them too.
const DOC_NAME = /^(pmc personnel files|(financial|medical|classified) documents|(project|test|user|technical) documentation|blueprints and technical documentation)$/i;

function docTypes(items) {
  const list = Array.isArray(items) ? items : Object.values(items || {});
  return list.filter(i => i && (DOC_IDS.includes(i.id) || DOC_NAME.test(i.name || '')))
    .map(i => {
      const s = seasonOf(i.id);
      // A document item with a known name but an id no season lists: a newer season's, not sorted yet.
      return { id: i.id, name: i.name, shortName: i.shortName || i.name, season: s ? s.season : null, seasonName: s ? s.name : 'Newer season (not sorted yet)' };
    })
    .sort((a, b) => (a.season ?? 99) - (b.season ?? 99) || a.name.localeCompare(b.name));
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

module.exports = { DOC_IDS, SEASONS, docTypes, docSpots };
