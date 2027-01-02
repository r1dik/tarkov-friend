'use strict';
// The search boxes' match: capitals, spaces, hyphens and dots don't have to be the game's ("rat cola" finds RatCola,
// "ak74" finds AK-74). The user, Jan 1: "so this shows rat cola as no barter".
const TextFind = (() => {
  const plain = s => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const split = s => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // has(text, query): the query as typed, or all its letters and digits run together from the start of a word.
  // Short queries in one piece only count as typed, so "mre" doesn't find "m reshala".
  function has(text, query) {
    const q = plain(query).trim();
    if (!q) return true;
    if (plain(text).includes(q)) return true;
    const bits = split(q), run = bits.join('');
    if (!run || (bits.length < 2 && run.length < 4)) return false;
    const words = split(text), all = words.join('');
    let at = 0;
    for (const w of words) { if (all.startsWith(run, at)) return true; at += w.length; }
    return false;
  }
  return { has };
})();
if (typeof module === 'object') module.exports = TextFind;
