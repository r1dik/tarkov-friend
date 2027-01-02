'use strict';
// The Allergic trait of a PvP season character: "Become allergic to 4 random items from the Provisions or
// Medication category". The game doesn't say which, so the player marks what each item did.
// The user, Dec 26 2026: "can we add a page to track what we are allergic to if we took the allergic trait".
const DRINK = '5448e8d64bdc2dce718b4568'; // tarkov.dev's category id for drinks
const KINDS = { ItemPropertiesFoodDrink: 'food', ItemPropertiesPainkiller: 'pill', ItemPropertiesStim: 'injector',
  ItemPropertiesMedKit: 'care', ItemPropertiesMedicalItem: 'care', ItemPropertiesSurgicalKit: 'care' };
const STATES = ['allergic', 'safe'];
const MODE = 'pvp-season'; // only the season character has traits
const TOTAL = 4; // season 2; it was 3 in season 1

// 'food' | 'drink' | 'pill' | 'injector' | 'care' (medkits, bandages, splints), or null for anything else.
function consumableKind(it) {
  const kind = KINDS[it?.properties?.propertiesType || it?.properties?.__typename] || null;
  if (kind !== 'food') return kind;
  return (it.categories || []).some(c => (c?.id || c) === DRINK) ? 'drink' : 'food';
}

// items: the item list; marks: { itemId: { state, at } }.
function allergyList(items, marks = {}) {
  return items.filter(i => i.kind)
    .map(i => ({ id: i.id, name: i.name, shortName: i.shortName || '', icon: i.icon || null, kind: i.kind, state: marks[i.id]?.state || null }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The ids the loot check warns about: the items marked allergic, and any other item sold under the same name
// (the game keeps some items under two ids, and the check can name either).
function allergicIds(items, marks = {}) {
  const marked = new Set(Object.keys(marks).filter(id => marks[id]?.state === 'allergic'));
  if (!marked.size) return marked;
  const names = new Set(items.filter(i => marked.has(i.id) && i.name).map(i => i.name));
  for (const i of items) if (i.kind && names.has(i.name)) marked.add(i.id);
  return marked;
}

module.exports = { allergicIds, consumableKind, allergyList, STATES, MODE, TOTAL };
