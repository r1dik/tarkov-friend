'use strict';
// The app's drawn floors are matched to tarkov.dev's maps list by floor name. When that list names a map's
// floors differently (an old saved copy, or tarkov.dev renames them), no pick would find its drawing and every
// floor would show the ground one (Icebreaker, Dec 23). Such a map then uses the app's own copy of the list its
// drawings were made for, so its floor picker always switches the drawing and its marks.
const OWN = require('./own-maps.json');

// Maps the app draws whole: their floors must be exactly the drawn ones. A floor too many has no drawing either.
const WHOLE = ['end-of-the-line', 'icebreaker', 'the-lab', 'the-labyrinth'];
// Maps with some floors or buildings drawn by the app, over tarkov.dev's drawing: every known floor must be there.
const PARTS = ['customs', 'interchange', 'reserve', 'streets-of-tarkov'];

// Maps the app drew before tarkov.dev did (End of the Line, Dec 29): missing from their list is expected, not a fault.
const AHEAD = ['end-of-the-line'];

const entryOf = (list, name) => list?.find?.(g => g?.normalizedName === name)?.maps?.find(m => m.projection === 'interactive') || null;
const names = m => (m?.layers || []).map(l => l.name);

function matches(list, name) {
  const theirs = entryOf(list, name), own = names(entryOf(OWN, name));
  if (!theirs) return false;
  const got = names(theirs);
  return own.every(n => got.includes(n)) && (!WHOLE.includes(name) || got.length === own.length);
}

// The drawn maps whose floors in this list aren't the ones the app has drawings for.
const mismatched = list => [...WHOLE, ...PARTS].filter(n => !matches(list, n) && !(AHEAD.includes(n) && !entryOf(list, n)));

// The list with those maps (and any map missing from it) taken from the app's own copy.
function fit(list) {
  const groups = Array.isArray(list) ? list.slice() : [];
  const own = new Set(mismatched(groups));
  for (const g of OWN) if (!entryOf(groups, g.normalizedName)) own.add(g.normalizedName);
  for (const name of own) {
    const g = OWN.find(x => x.normalizedName === name);
    const i = groups.findIndex(x => x?.normalizedName === name);
    if (i < 0) groups.push(g);
    else groups[i] = { ...groups[i], maps: [...(groups[i].maps || []).filter(m => m.projection !== 'interactive'), ...g.maps] };
  }
  return { list: groups, own: [...own].filter(n => !AHEAD.includes(n) || entryOf(list, n)) };
}

module.exports = { OWN, WHOLE, PARTS, entryOf, mismatched, fit };
