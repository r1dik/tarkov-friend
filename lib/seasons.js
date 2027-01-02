'use strict';
// When each PvP season really began, where tarkov.dev's date is off.
// Season 2 (UNTAR Control) began on Dec 26 2026: the servers went down for update 1.4 at 07:00 UTC and came
// back with the season on. tarkov.dev has it starting on Oct 5, while season 1 was still running (it ended on
// Dec 7), so season 1's quests and game logs would count as season 2's.
// Its end is what both tarkov.dev and the countdown in the game (by a guide of Dec 26) gave that day.
const KNOWN = {
  '6ae4930d8814ccf1cd045e5b': { number: 2, start: Date.parse('2026-12-26T07:00:00Z'), end: Date.parse('2027-06-30T09:00:00Z') },
};
const ms = v => (typeof v === 'number' ? v : Date.parse(v || '') || 0);

// season: { id, name, start, end } as tarkov.dev has it. before: the season the app had before it, if any.
// A season can't have begun before the last one ended, nor before a later start already settled on for it.
function withRealStart(season, before = null) {
  if (!season?.id || !season.start) return season;
  const starts = [ms(season.start), KNOWN[season.id]?.start || 0];
  if (before?.id && before.id === season.id) starts.push(ms(before.start));
  else if (before?.id && ms(before.end) && ms(before.end) <= Date.now()) starts.push(ms(before.end));
  return { ...season, start: Math.max(...starts), ...(KNOWN[season.id] ? { number: KNOWN[season.id].number } : {}) };
}

// Has the newest season ended? The Documents tab goes by this (the user, Dec 27: "show the documents tab and hide it
// when the season ends"), so it only says yes when it's sure: an end that isn't known counts as still running.
// season: what tarkov.dev has now, or null; last: { id, end } the app kept from before, for when tarkov.dev has
// nothing or already lists the next season; playedAt: when the game's log last said it was in PvP season mode.
function seasonOver({ season = null, last = null, playedAt = 0, now = Date.now() } = {}) {
  const begun = !!season?.id && !!ms(season.start) && ms(season.start) <= now;
  const newest = Object.entries(KNOWN).map(([id, k]) => ({ id, end: k.end })).sort((a, b) => b.end - a.end)[0];
  const s = begun ? season : last?.id ? last : newest;
  // A date moved forward counts; one earlier than the end the game showed is taken for a mistake.
  const end = Math.max(ms(s.end), KNOWN[s.id]?.end || 0);
  return !!end && end <= now && !(playedAt > end);
}

module.exports = { KNOWN, withRealStart, seasonOver };
