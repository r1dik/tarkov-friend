'use strict';
// Flea fee and "who pays the most" for one item.
const TextFind = require('../public/textfind');

// Standard flea listing fee (see the Trading page on the EFT wiki). Ti and Tr come from the API,
// so a new season with different rates is picked up automatically.
function fleaFee(basePrice, sellPrice, { Ti = 0.03, Tr = 0.03, count = 1, intelCenter = 0, hideoutManagement = 0 } = {}) {
  if (!basePrice || !sellPrice) return 0;
  const V0 = basePrice;
  const VR = sellPrice;
  let P0 = Math.log10(V0 / VR);
  let PR = Math.log10(VR / V0);
  if (VR < V0) P0 = Math.pow(P0, 1.08);
  if (VR >= V0) PR = Math.pow(PR, 1.08);
  let IC = 1;
  if (intelCenter >= 3) IC = 1 - (0.01 * hideoutManagement + 1) * 0.3;
  return Math.ceil((V0 * Ti * Math.pow(4, P0) * count + VR * Tr * Math.pow(4, PR) * count) * IC);
}

const ODD_OFFER = 3;

// Listing just under the lowest offer is what you'd realistically do; fall back to the 24h average.
function analyzeItem(item, flea, settings = {}) {
  const playerLevel = settings.playerLevel ?? 1;
  const feeOpts = { Ti: flea.Ti, Tr: flea.Tr, intelCenter: settings.intelCenter ?? 0, hideoutManagement: settings.hideoutManagement ?? 0 };

  // tarkov.dev lists a price of 0 for things no trader pays for (quest items): that isn't a buyer.
  // Best first; settings.lockedTraders names the ones this character can't sell to yet.
  const sells = (item.traderSell || []).filter(o => o.priceRUB >= 1).sort((a, b) => b.priceRUB - a.priceRUB);
  const traders = sells.filter(o => !settings.lockedTraders?.has(o.trader));
  const bestTrader = traders[0] || null;
  const lockedTrader = sells.find(o => settings.lockedTraders?.has(o.trader) && o.priceRUB > (bestTrader?.priceRUB || 0)) || null;
  const cheapestBuy = (item.traderBuy || []).filter(o => o.priceRUB >= 1).reduce((best, o) => (!best || (o.priceRUB || Infinity) < (best.priceRUB || Infinity) ? o : best), null);

  const fleaPrice = item.lastLow || item.avg24h || null;
  const canFlea = flea.enabled !== false && !item.noFlea && fleaPrice != null;
  const fleaLocked = playerLevel < (flea.minPlayerLevel ?? 15);
  // One silly listing (a ring at 500k that sells for 7k) isn't what you'd get: when the lowest offer is far over
  // the 24 h average, selling is worked out from the average. Buying still costs the lowest offer.
  const oddLow = !!(item.lastLow && item.avg24h && item.lastLow > item.avg24h * ODD_OFFER);
  const sellAt = oddLow ? item.avg24h : fleaPrice;
  const fee = canFlea ? fleaFee(item.basePrice, sellAt, feeOpts) : null;
  const fleaNet = canFlea ? sellAt - fee : null;

  let verdict;
  if (!canFlea && !bestTrader) verdict = { sellTo: 'none', reason: item.noFlea ? "Can't be sold on the flea, and no trader buys it." : flea.shut ? "No trader buys it, and the season's flea isn't open yet." : 'No price data yet.' };
  else if (!canFlea) verdict = { sellTo: 'trader', trader: bestTrader.trader, reason: item.noFlea ? "Can't be sold on the flea." : flea.shut ? "The season's flea isn't open yet." : 'No flea offers right now.' };
  else if (!bestTrader) verdict = { sellTo: 'flea', reason: 'No trader buys it.' };
  else if (fleaNet > bestTrader.priceRUB) {
    verdict = { sellTo: 'flea', trader: bestTrader.trader, gain: fleaNet - bestTrader.priceRUB, reason: `Flea beats ${bestTrader.trader} by ₽${fmt(fleaNet - bestTrader.priceRUB)} after the fee.` };
  } else {
    verdict = { sellTo: 'trader', trader: bestTrader.trader, gain: bestTrader.priceRUB - fleaNet, reason: `${bestTrader.trader} beats the flea by ₽${fmt(bestTrader.priceRUB - fleaNet)} after the fee.` };
  }
  if (verdict.sellTo === 'flea' && fleaLocked) {
    verdict = bestTrader
      ? { sellTo: 'trader', trader: bestTrader.trader, fleaLater: true, reason: `Flea unlocks at level ${flea.minPlayerLevel}; it would net ₽${fmt(fleaNet - bestTrader.priceRUB)} more then.` }
      : { sellTo: 'flea', locked: true, reason: `No trader buys it. Flea unlocks at level ${flea.minPlayerLevel}.` };
  }

  const bestValue = Math.max(bestTrader?.priceRUB || 0, fleaLocked ? 0 : (fleaNet || 0));
  return {
    fleaPrice,
    oddLow: canFlea && oddLow,
    fee,
    fleaNet,
    fleaLocked,
    bestTrader,
    traders,
    lockedTrader,
    cheapestBuy,
    perSlot: bestValue ? Math.round(bestValue / (item.slots || 1)) : null,
    verdict,
  };
}

function fmt(n) { return Math.round(n).toLocaleString('en-US'); }

// Simple token search over name + short name, best matches first.
function searchItems(items, query, limit = 50) {
  const q = String(query || '').toLowerCase().trim();
  if (q.length < 2) return [];
  const tokens = q.split(/\s+/);
  const scored = [];
  for (const it of items) {
    const name = (it.name || '').toLowerCase();
    const short = (it.shortName || '').toLowerCase();
    if (!tokens.every(t => name.includes(t) || short.includes(t)) && !TextFind.has(name, q) && !TextFind.has(short, q)) continue;
    let score = 0;
    if (short === q) score += 100;
    if (name === q) score += 90;
    if (short.startsWith(q)) score += 40;
    if (name.startsWith(q)) score += 30;
    score -= name.length / 100;
    scored.push([score, it]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map(s => s[1]);
}

// Can this character buy a trader's offer now? levels: trader name -> loyalty level (unset counts as 1);
// done: the quests finished (left out, offers behind a quest count as open).
function canBuy(offer, levels = {}, done = null) {
  return (offer.level || 1) <= (levels[offer.trader] || 1) && !(offer.quest && done && !done.has(offer.quest));
}

module.exports = { fleaFee, analyzeItem, searchItems, canBuy };
