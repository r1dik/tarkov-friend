'use strict';
// What an extract asks of you, short enough to read off the map in a raid (the user, Dec 27 2026: "add the special
// requirements on the extracts too. Like Paracord, path to lighthouse required gps, tunnel required 7 intelligence").
//
// tarkov.dev has the item or money to hand over and the switches. It has no gear, skill, time or solo rules, so those
// are kept here by map and extract name. Each one: short (on the map; null when it is only a remark), text (in words),
// and ask: true when just one guide has it or guides disagree. Those carry a "?" on the map and "Players report" in words.
const need = (short, text, more) => ({ short, text, ...more });
// items: what to bring, by tarkov.dev's names, for the Item uses tab.
const ask = (short, text, more) => need(short, text, { ask: true, ...more });

const GEAR = {
  climb: [need('Red Rebel + Paracord', 'Bring a Red Rebel ice pick and Paracord.', { items: ['Red Rebel ice pick', 'Paracord'] }), need('No armor vest', 'Take your armor vest off first. Carrying it in your backpack is fine.')],
  noPack: need('No backpack', 'Go with no backpack on, or it won\'t take you.'),
  flareLit: need('Green flare lit', 'Open only in raids where a green flare or smoke is burning there. You don\'t need a flare of your own.'),
  factoryKey: need('Factory key', 'Bring the Factory emergency exit key for its door.', { items: ['Factory emergency exit key'] }),
  gps: need('GPS', 'You need a GPS on you.', { items: ['Bushhell ExfilTrack Portable GPS Navigator'] }),
  un: need('Neutral with UN', 'Only if the UN troops aren\'t hostile to you.'),
  solo: ask('Solo only', 'solo players only'),
  late: ask('Opens later', 'opens later in the raid'),
  unknown: need('?', 'New this season. I found nobody who says what it needs, so check the game\'s own list.'),
};
// One that opens later in the season: the season's guide says nothing of the flare it waits for otherwise.
GEAR.flareOnce = { ...GEAR.flareLit, inSeason: ask('Green flare lit', 'outside the season it\'s open only when a green flare or smoke is burning there. Nobody says if that still holds in the season') };
// Times. They show as what the raid timer says (see onTheTimer); minutes in are for a map whose raid length isn't known.
const opens = min => ask(`${min} min in`, `opens ${min} minutes into the raid`, { opensAt: min });
const opensLeft = left => need(`At ${left} min left`, `Opens when the raid timer says ${left}:00.`, { left });
const train = (from, to) => need(`${from}-${to} min in`, `The train comes about ${from} to ${to} minutes into the raid and waits 7 minutes. Be on board when it leaves.`, { more: true, train: [from, to] });

// In every mode. For PMC and shared extracts; Scav ones have no such rules.
const EXTRACT_NEEDS = {
  factory: { cellars: [GEAR.factoryKey], 'med tent gate': [GEAR.factoryKey],
    'gate 0': [ask('Factory key', 'one guide says its door needs the Factory emergency exit key, others say it\'s open', { items: ['Factory emergency exit key'] })] },
  customs: { 'old gas station': [GEAR.flareLit], // the user, Dec 22
    'zb-1013': [need('ZB-1013 key', 'Bring the ZB-1013 key for its door. Older guides say the Factory key, which stopped working in patch 1.2.', { items: ['ZB-1013 key'] })] },
  woods: { 'zb-014': [need('ZB-014 key', 'Bring the ZB-014 key for its door.', { items: ['ZB-014 key'] }), GEAR.flareLit], 'zb-016': [GEAR.flareLit], // in the season too: the user saw it lit when it opened, Dec 27
   
    'ruaf gate': [ask('Green flare', 'it takes a green flare. Guides disagree on whether one has to be burning there or you fire your own', { items: ['RSP-30 reactive signal cartridge (Green)'] })] },
  shoreline: { 'climber\'s trail': GEAR.climb, 'pier boat': [GEAR.flareOnce] },
  lighthouse: { 'mountain pass': GEAR.climb, 'armored train': [train(20, 25)] },
  reserve: { 'cliff descent': GEAR.climb, 'sewer manhole': [GEAR.noPack], 'armored train': [train(24, 28)],
    'bunker hermetic door': [need(null, 'The lever opens it for 4 minutes and sounds a siren.')] },
  interchange: { 'saferoom exfil': [need('#11SR keycard', 'Swipe an Object #11SR keycard at its panel.', { items: ['Object #11SR keycard'] })],
    'hole in the fence': [ask('No backpack', 'no backpack on, and it may not be in the game any more')] },
  'streets-of-tarkov': { courtyard: [need('Green smoke lit', 'Open only in raids where green smoke is burning there.')] },
  'the-lab': { 'ventilation shaft': [GEAR.noPack], 'sewage conduit': [need(null, 'After the button the water takes about 80 seconds to drain.')] },
  'the-labyrinth': { 'the way up': [need('15 min in', 'Opens 15 minutes into the raid.', { opensAt: 15 })] },
  // Four guides of Dec 28 on the water, which copy nothing from each other; Povodyr's Path has its map from tarkov.dev.
  'end-of-the-line': { 'flooded basement': [need('Drain water', 'Drain the water first, with the switch in the railway control room. Guides call it the Block A switch.'),
    ask('No backpack', 'go with no backpack on. One guide says only large ones are refused')] },
  icebreaker: { helicopter: [need('Fire green flare', 'Fire a green flare of your own to call it.', { items: ['RSP-30 reactive signal cartridge (Green)'] }), ask(null, 'the fare may have gone up to €4,000')] },
};

// PvP season 2 (UNTAR Control, from Dec 26 2026). The patch notes name the maps and the kinds of rules, not the
// extracts. GPS at Path to Lighthouse and Outskirts, Intellect 7 at Tunnel, Endurance 8 at Village Ford (Dec 28) and ZB-016's
// time are the user's own word; no question mark means at
// least two sources that don't copy each other.
const SEASON_NEEDS = {
  customs: { 'trailer park': [GEAR.gps], 'zb-1011': [GEAR.late], // The game's own clock on the user's picture (Dec 27) ran out 10 minutes in, as the guide has it.
    'railroad to reserve': [GEAR.solo, need('10 min in', 'Opens 10 minutes into the raid.', { opensAt: 10 })], 'un checkpoint': [GEAR.un], 'un dorms v-ex': [GEAR.un] },
  woods: { outskirts: [GEAR.gps], 'un roadblock south': [GEAR.un], 'un bridge v-ex': [GEAR.un], 'zb-016': [opensLeft(20)], // the user, Dec 27
   
    'ruaf gate': [GEAR.late, GEAR.solo], 'abandoned un post': [ask('No backpack', 'go with no backpack on')], 'village ford': [need('Endurance 8', 'Your Endurance skill has to be level 8.')] },
  interchange: { 'railway exfil': [opens(15)], 'un checkpoint': [GEAR.un], 'un power station v-ex': [GEAR.un], 'roadside pipeline': [GEAR.noPack, GEAR.solo], 'exit to railway': [GEAR.unknown] },
  'ground-zero': { 'nakatani basement stairs': [ask('Endurance 5', 'needs Endurance level 5')], 'emercom checkpoint': [opens(15)], 'un police cordon v-ex': [GEAR.un], 'meat truck hatch': [GEAR.noPack, GEAR.solo] },
  shoreline: { tunnel: [need('Intellect 7', 'Your Intellect skill has to be level 7.')], 'path to lighthouse': [GEAR.gps], 'railway bridge': [opens(10), GEAR.solo],
    'pier boat': [GEAR.late], 'un checkpoint': [GEAR.un], 'un road to north v-ex': [GEAR.un] },
  'streets-of-tarkov': { 'sewer river': [ask('No backpack', 'go with no backpack on')], 'stylobate building elevator': [GEAR.late], 'crash site': [GEAR.late], 'un expo checkpoint': [GEAR.un], 'un primorsky v-ex': [GEAR.un] },
  lighthouse: { 'passage to shoreline': [ask('No backpack', 'go with no backpack on')], 'southern road': [GEAR.late], 'un checkpoint north': [GEAR.un], 'un road to reserve v-ex': [GEAR.un] },
};

const needsKey = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").trim();
// One mark can stand for two extracts in the same place: a rule of one of them says which.
function needsFrom(table, view, e) {
  const names = e.names || [e.name || ''], rules = table[view.replace(/-21$/, '')] || {};
  const seen = new Set();
  return names.flatMap(n => (rules[needsKey(n)] || []).map(x => (names.length > 1 ? { ...x, only: n } : x)))
    .filter(x => { const k = `${x.short}|${x.text}`; return !seen.has(k) && seen.add(k); });
}

// A time as the raid timer shows it: what's left of the raid. mins: how long raids on this map last, by tarkov.dev, the
// same number the app's own raid clock runs on.
function onTheTimer(x, mins) {
  if (!mins) return x;
  if (x.train) { const [a, b] = x.train.map(t => mins - t); return b > 0 ? { ...x, short: `At ${a}-${b} min left`, text: `The train comes when the raid timer says about ${a} to ${b} minutes and waits 7 minutes. Be on board when it leaves.` } : x; }
  if (x.left) return { ...x, opensAt: mins - x.left };
  const left = x.opensAt ? mins - x.opensAt : 0;
  return left > 0 ? { ...x, short: `At ${left} min left`, text: `${x.ask ? 'opens' : 'Opens'} when the raid timer says ${left}:00${x.ask ? '' : '.'}` } : x;
}

// Everything one extract asks for on the map that is open: what to hand over, switches, who has to come along, gear, then the season's rules.
function extractNeeds(e, view = app.viewMap) {
  const out = [], name = needsKey(e.name), pmc = e.faction !== 'scav';
  const cash = { '5449016a4bdc2d6f028b456f': '₽', '5696686a4bdc2da3298b456a': '$', '569668774bdc2da2298b4568': '€' }[e.pay?.id];
  if (e.pay) {
    const n = Number(e.pay.count), what = e.pay.name || e.pay.shortName || 'an item';
    const brief = what.replace(/^Note with code word (.+)$/, '$1 note').replace(/^(Minefield map) \(.*\)$/, '$1');
    out.push(cash ? need(`${cash}${n.toLocaleString('en-US')}`, `Pay ${cash}${n.toLocaleString('en-US')}`) : need(`${n > 1 ? `${n} × ` : ''}${brief}`, `Hand over ${n > 1 ? `${n} × ` : ''}${what}`));
  }
  // In the order you pull them: power first, the extract's own button last. tarkov.dev lists them in any order.
  const turn = s => (/power/i.test(s) ? 0 : /extract|exfil/i.test(s) ? 2 : 1);
  const sws = [...new Set([...(EXTRACT_FIXES[view]?.switches?.[name] || []), ...(e.switches || [])])].sort((a, b) => turn(a) - turn(b));
  sws.forEach((sw, i) => out.push(need(i ? null : /power/i.test(sw) ? 'Power on' : 'Switch', `Pull first: ${sw}`, { more: true })));
  if (/\(co-?op\)/.test(name)) out.push(need('PMC + Scav', 'A PMC and a player Scav have to leave together.'));
  if (/\(flare\)/.test(name)) out.push(need('Fire green flare', 'Fire a green flare of your own at the exit first.'));
  if (pmc) out.push(...needsFrom(EXTRACT_NEEDS, view, e));
  const mins = apiMapFor(view)?.raidDuration;
  return out.concat(seasonNeeds(e, view)).map(x => onTheTimer(x.inSeason && seasonTwo() ? x.inSeason : x, mins));
}

const needText = x => `${x.only ? `${x.only}: ` : ''}${x.ask ? `${x.only ? 'players' : 'Players'} report: ` : ''}${x.text}`;
const extractConditions = e => extractNeeds(e).map(needText);
// The short ones, for the map and the lists: "GPS", "Solo only?".
function needChips(needs) {
  const by = new Map();
  for (const x of needs) if (x.short) by.set(x.short, (by.get(x.short) ?? true) && !!x.ask);
  return [...by].map(([s, unsure]) => (unsure ? `${s}?` : s));
}
const needChipsHtml = needs => {
  const chips = needChips(needs);
  return chips.length ? `<span class="ex-need">${chips.map(c => `<b${/\?$/.test(c) ? ' class="unsure"' : ''}>${esc(c)}</b>`).join(' ')}</span>` : '';
};
// What the short ones can't say: which switches, how long a train waits.
const needRemarks = needs => needs.filter(x => !x.short || x.more).map(needText).join(' · ');

if (typeof module === 'object') module.exports = { EXTRACT_NEEDS, SEASON_NEEDS };
