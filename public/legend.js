'use strict';
// The legend in the map's sidebar: each box under Show has its mark beside it, and a box that puts out several has a
// line under it with the ones on this map right now. The marks come from marks.js, as the map's own do.

// A mark as it looks on the map, its middle in the middle of the slot. size: smaller where the real one is too big for
// a line of text. half: half the size of a mark the map holds by its corner.
const legendMark = (html, { size = 1, half = 0, cls = '' } = {}) => `<span class="mk" aria-hidden="true"><span class="mk-at" style="transform:scale(${size})">${half ? `<span class="mk-hold ${cls}" style="left:${-half}px;top:${-half}px">${html}</span>` : html}</span></span>`;

// The face of this map's first boss of a kind, or of any map's when this one has none.
function legendFace(is) {
  const b = bossesOn(app.viewMap).find(is) || app.maps.flatMap(m => m.bosses || []).find(is);
  return b ? [{ name: b.name, image: b.image }] : [{ name: '?' }];
}
const qMark = (kind, more) => legendMark(MARK.quest(kind, PALETTE[0], more), { half: 7 });
const exMark = cls => legendMark(exDot(cls), { size: /mine/.test(cls) ? 0.7 : 0.9 });
const LEGEND = {
  quests: () => [qMark('zone'), 'Where one of your quests sends you. Each quest has its own color, the same as in the list above.'],
  available: () => [qMark('zone'), 'Drawn the same as your own quests. Click one on the map: it says "not started".'],
  pmc: () => [exMark('pmc'), 'A way out for PMCs. Its name stands beside the map, with a line to it.'],
  scav: () => [exMark('scav'), 'A way out for scavs.'],
  transits: () => [exMark('transit'), 'Takes you to another map.'],
  bosses: () => [legendMark(MARK.bosses('bosses', legendFace(b => !isCultist(b) && !isUntar(b))), { size: 0.62 }), 'The boss who can spawn there. The number on the map is the chance in a raid.'],
  cultists: () => [legendMark(MARK.bosses('cultists', legendFace(isCultist)), { size: 0.62 }), 'Purple ring: cultists, at night only. The number on the map is the chance in a raid.'],
  untar: () => [legendMark(MARK.bosses('untar', legendFace(isUntar)), { size: 0.62 }), 'Blue ring: UN soldiers. The number on the map is the chance in a raid.'],
  doors: () => [`<span class="mk-lock">${legendMark(MARK.lock(''), { size: 0.8 })}</span>`, "The small square is the door. The tag beside it names the key."],
  switches: () => [legendMark(MARK.switch(), { size: 0.85 }), 'A switch or lever you can use.'],
  safes: () => [legendMark(MARK.loot('safe')), 'A safe.'],
  caches: () => [legendMark(MARK.loot('cache')), 'A hidden cache: a buried barrel or a cache in the ground.'],
  jackets: () => [legendMark(MARK.loot('jacket')), 'A jacket: keys and small things.'],
  cabinets: () => [legendMark(MARK.loot('cabinet')), 'A filing cabinet. A number beside it is how many stand side by side there.'],
  valuables: () => [legendMark(MARK.valuable('mid')), 'An item worth more than the amount you pick can lie here. The color says how much the best one is worth.'],
  bpdocs: () => [legendMark(MARK.doc('T')), "Battle pass documents can lie here. The letter is the document type's first letter."],
  puzzles: () => [legendMark(MARK.puzzle('key', 1)), 'Keys, doors, switches and tools for the trap chambers. Each chamber has its own color.'],
  spawns: () => [legendMark(MARK.spawn()), 'PMCs can spawn around here. Click an X on the map to see each spot it stands for, and again to fold them back.'],
  near: () => [legendMark(MARK.spawn({ near: 0 }), { size: 0.8 }), 'Your first screenshot of a raid, in its first minute, lights up the PMC spawns close to you: within 150 m, less on a small map, or else the nearest one. Another player can have started there. It goes away 3 minutes into the raid. None in Scav raids or PvE. The distance is the app\'s own pick: the game doesn\'t say how far apart players start.'],
  names: () => [legendMark(MARK.place('Aa', true)), 'White names of camps, outposts and other big places. Room and shop names stay.'],
  me: () => [legendMark(MARK.me(0), { size: 0.66, half: 14, cls: 'me' }), 'You, where you took your last screenshot. It points the way you were looking.'],
  path: () => [legendMark(`<svg class="mk-path" width="34" height="10" viewBox="-17 -5 34 10">${PATH_LINES.map(l => `<path class="${l.className}" d="M-11 0H11.5" fill="none" stroke="${l.color}" stroke-width="${l.weight}" stroke-dasharray="${l.dashArray}"/>`).join('')}</svg>`, { size: 0.8 }), 'The way you went, from one screenshot to the next.'],
};
// The line under a box: [what to look for on the map, the mark (from the text on it), what it is, more on hover].
// Only the ones on the map show, so the line never explains a mark that isn't there.
const LEGEND_KEYS = {
  quests: [
    ['[class="qm zone"]', () => qMark('zone'), 'go here', 'The place a quest step happens at.'],
    ['.qm.about:not(.unsure)', () => qMark('zone', { near: 1 }), 'about here', 'From player guides: the place is somewhere around the mark.'],
    ['.qm.about.unsure', () => qMark('zone', { near: 1, unsure: true }), 'not confirmed', 'Only one player guide has this place, or guides disagree.'],
    ['[class="qm item"]', () => qMark('item'), 'item may be here', 'A quest item can lie here. It can have several such spots.'],
    ['.lk.quest', () => `<span class="mk-lock">${legendMark(MARK.lock('', true), { size: 0.8 })}</span>`, 'needs a key', 'A locked door one of your quests needs, with the name of its key.'],
  ],
  transits: [
    ['.ex-dot.shared:not(.mine)', () => exMark('shared'), 'PMC + scav', 'A way out for both. Some need a PMC and a scav together.'],
    ['.ex-dot.mine:not(.red, .ask)', () => exMark('pmc mine'), 'yours this raid', "White ring: on this raid's own list."],
    ['.ex-dot.mine.ask:not(.red)', () => exMark('pmc mine ask'), 'yours, with a ? or a clock', "Yellow ring: on this raid's list, and the game shows ??:??:?? or a clock next to it."],
    ['.ex-dot.mine.red', () => exMark('pmc mine red'), 'closed', "Dark red: the game had it in red when you last brought up the list."],
  ],
  cabinets: [
    ['.loot.cabinet:not(.many)', () => legendMark(MARK.loot('cabinet')), 'one cabinet', 'One filing cabinet.'],
    ['.loot.cabinet.many', t => legendMark(MARK.loot('cabinet', Number(t))), 'several side by side', 'The number is how many filing cabinets stand side by side.'],
  ],
  valuables: VALUE_TIERS.map(([t, from], i) => [`.val.${t}`, () => legendMark(MARK.valuable(t)), from ? `${from / 1000}k+` : `under ${VALUE_TIERS[i - 1][1] / 1000}k`, 'What the best item that can lie there is worth, in roubles.']).reverse(),
  bpdocs: [
    ['[class="bpdoc"]', t => legendMark(MARK.doc(t)), 'one type', "The letter is the document type's first letter."],
    ['[class="bpdoc many"]', t => legendMark(MARK.doc(t, ' many')), 'several types', 'The number is how many types can lie here.'],
    ['.bpdoc.reported:not(.unsure, .wide)', t => legendMark(MARK.doc(t, ' reported')), 'found by players', "Dashed: players found them here. tarkov.dev has no spots yet. The letter is the type's first letter."],
    ['.bpdoc.reported.wide', t => legendMark(MARK.doc(t, ' reported wide')), 'one or the other', 'Dashed: players found one of these two types here.'],
    ['.bpdoc.reported.unsure', t => legendMark(MARK.doc(t, ' reported unsure')), 'not confirmed', 'Only one player guide has this spot. Click it on the map: it says whether they were found there or should be.'],
  ],
  puzzles: [['key', 1, 'key'], ['door', 1, 'chamber door'], ['switch', 1, 'switch'], ['wheel', 0, 'valve wheel'], ['torch', 0, 'gas torch'], ['sealed', 0, 'sealed door']]
    .map(([k, c, word]) => [`.puz-${k}`, () => legendMark(MARK.puzzle(k, c)), word, c ? 'The number and the color are the trap chamber it belongs to.' : ''])
    .concat([['.puz.up', () => legendMark(MARK.puzzle('key', 1, true), { size: 0.85 }), 'upstairs', 'Dashed outline: upstairs.']]),
  path: [
    ['.path-stop.first', () => legendMark(MARK.stop(''), { size: 0.62, half: 11 }), 'where you started', 'Your first screenshot of the raid.'],
    ['.path-stop:not(.first)', () => legendMark(MARK.stop(null), { size: 0.8, half: 11 }), 'a screenshot', 'Each later screenshot.'],
  ],
};
// A line stands under its box, or under the picker that belongs to the box.
const LEGEND_AFTER = { valuables: 'valuables-min-row', bpdocs: 'bpdocs-type-row' };

const LEGEND_FIXED = ['transits', 'path']; // the line under these is about marks of more than this box

function renderLegend() {
  const root = mapView.map?.getContainer();
  const put = (el, html) => { if (el.shownHtml !== html) { el.shownHtml = html; el.innerHTML = html; } };
  for (const k of LAYER_KEYS) {
    const box = $(`#layer-${k}`), row = box.closest('label');
    let slot = row.querySelector('.mk-slot');
    if (!slot) { slot = document.createElement('span'); slot.className = 'mk-slot'; box.after(slot); }
    const [mark, says] = LEGEND[k]();
    slot.title = says;
    if (!LEGEND_KEYS[k]) { put(slot, mark); continue; }
    let line = $(`#legend-${k}`);
    if (!line) {
      line = document.createElement('div');
      line.className = 'mk-keys'; line.id = `legend-${k}`;
      (LEGEND_AFTER[k] ? $(`#${LEGEND_AFTER[k]}`) : row).after(line);
    }
    const on = LEGEND_KEYS[k].map(([find, html, word, more]) => { const el = root?.querySelector(find); return el && { mark: html(el.textContent), word, more }; }).filter(Boolean);
    // The box's own mark is one that's on this map: with jackets only, a J and not a C.
    put(slot, on.length && !LEGEND_FIXED.includes(k) && !on.some(o => o.mark === mark) ? on[0].mark : mark);
    put(line, on.map(o => `<span class="mk-key"${o.more ? ` title="${esc(o.more)}"` : ''}>${o.mark}${esc(o.word)}</span>`).join(''));
    line.hidden = !on.length;
  }
}
