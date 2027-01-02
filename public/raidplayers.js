'use strict';
// How many players a raid on this map holds (the user, Dec 29 2026: "put how many players can spawn on each map down on
// the side panel of the map by RAID"). The numbers are tarkov.dev's, "10-12" for each map, the same in PvP and the
// season. They count PMCs: player Scavs come in later on top (guides, Dec 28 2026; tarkov.dev doesn't say).
const OWN_GROUP = new Set(['icebreaker']); // "You will not be matched with random players on Icebreaker" (its patch notes)
function playersRange(text) {
  const m = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(text ?? '');
  if (!m) return null;
  const low = +m[1], high = +(m[2] || m[1]);
  // The Labyrinth's "5-5": guides say one to five get in.
  return high < 1 || low > high ? null : low === high ? `up to ${high}` : `${low} to ${high}`;
}
// maps: the map shown, then the ones shown as it (night Factory, Labs Dark). kinds: what those raids are called.
// { text, title } for the line under "Raid", or null when tarkov.dev has no number.
function raidPlayers(maps, mode, kinds = []) {
  if (!maps.length) return null;
  if (mode === 'pve') return { text: 'No other players here in PvE, only your own group', title: 'The other PMCs in PvE are bots.' };
  const ranges = maps.map(m => playersRange(m.players));
  if (!ranges[0]) return null;
  const own = OWN_GROUP.has(maps[0].normalizedName), split = ranges.some(r => r && r !== ranges[0]);
  const count = split ? ranges.map((r, i) => r && `${r}${kinds[i] ? ` (${kinds[i]})` : ''}`).filter(Boolean).join(', ') : ranges[0];
  return own ? { text: `Players: ${count}, only your own group`, title: 'You aren\'t matched with other players on this map.' }
    : { text: `Player PMCs: ${count}`, title: 'Players who start the raid as PMCs. Player Scavs who join later aren\'t counted.' };
}

if (typeof module === 'object') module.exports = { playersRange, raidPlayers };
