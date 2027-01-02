'use strict';
// Season 2's new quests (update 1.4, Dec 26 2026), written in by hand from player guides until tarkov.dev has them: on
// Dec 29 it had none. Each one goes by itself once tarkov.dev lists a quest of that name from that trader, and what he
// marked on it moves to the real one (see withNewQuests and moved).
//
// Only quests whose steps are known are here. sure: false on a step or a spot: one guide only, or the guides disagree; it
// shows with a "?". near: how far off the mark can be, in metres. The points are what tarkov.dev's map data already has
// at the place a guide describes (an exit, a transit, a locked door), never read off anybody's map.
// These have no game ids, so the game's log can't tick them.

const TRADERS = { Jaeger: '5c0647fdd443bc2504c2d371', Peacekeeper: '5935c25fb3acc3127c3d8cd9', Ragman: '5ac3b934156ae10c4430e83c', Therapist: '54cb57776803fa99248b456e', Prapor: '54cb50c76803fa8b248b4571' };
const ITEMS = {
  knife: ['6afee583485e0a6ca804e6bc', "Killer's knife", 'Killer'], jammer: ['5ac78a9b86f7741cca0bbd8d', 'Signal Jammer', 'Jammer'],
  psp1: ['5d80cb3886f77440556dbf09', 'RB-PSP1 key', 'RB-PSP1'], psp2: ['5d95d6fa86f77424484aa5e9', 'RB-PSP2 key', 'RB-PSP2'],
  psv1: ['5d80cb5686f77440545d1286', 'RB-PSV1 key', 'RB-PSV1'], psv2: ['5d95d6be86f77424444eb3a7', 'RB-PSV2 key', 'RB-PSV2'],
  emercom: ['5ad5db3786f7743568421cce', 'EMERCOM medical unit key', 'EMC'], mines: ['675aaa003107dac10006332f', 'Minefield map (Reserve)', 'Mines'],
  server: ['6b0cdc0f5d133494da009eac', 'NODE-3 facility server', 'Server'], records: ['6b107659bb418733390b35a5', 'NODE-3 patient medical records', 'Med records'],
  suit: ['6b1079cff4aa126ae405f8f4', 'HM-v2 suit kit', 'HM-v2'], tunnel: ['6b0845d2e75ad38c4d093c41', 'Tunnel map', 'Tunnels'], route: ['6b1054ec890e372afd0ae56f', "Povodyr's map", 'Route'],
  t30: ['628e1ffc83ec92260c0f437f', 'Gruppa 99 T30 backpack (Black)', 'T30'], medpack: ['5e4abc6786f77406812bd572', 'LBT-2670 Slim Field Med Pack (Black)', 'SFMP'],
  sicc: ['5d235bb686f77443f4331278', 'S I C C organizational pouch', 'S I C C'], otv: ['64abd93857958b4249003418', 'Interceptor OTV body armor (UCP)', 'OTV'],
  trooper: ['5c0e655586f774045612eeb2', 'HighCom Trooper TFO body armor (MultiCam)', 'Trooper'], attack: ['5ab8ebf186f7742d8b372e80', 'SSO Attack 2 raid backpack (Khaki)', 'Attack 2'],
  exped: ['5d1b371186f774253763a656', 'Expeditionary fuel tank', 'Fuel'], metal: ['5d1b36a186f7742523398433', 'Metal fuel tank', 'Fuel'],
  briefcase: ['6aede7fbb7967b4f540fd89d', 'Briefcase with documents (Season 2)', 'Briefcase S2'],
};
const item = k => ({ id: ITEMS[k][0], name: ITEMS[k][1], shortName: ITEMS[k][2] });
const RUB = '5449016a4bdc2d6f028b456f', EUR = '569668774bdc2da2298b4568';

// One place a step happens at: map, x, y, z, how far off it can be.
const spot = (map, x, y, z, near, sure = true) => ({ map, position: { x, y, z }, near, sure });
const step = (type, description, maps = [], more = {}) => ({ type, description, maps: [].concat(maps), ...more });
const got = (experience, rub, eur, ...rest) => ({ experience, items: [...(rub ? [[RUB, rub]] : []), ...(eur ? [[EUR, eur]] : []), ...rest] });
const EOL = 'end-of-the-line';
const NO_UN = "Don't attack UN soldiers. A UNTAR radio from Peacekeeper, in a special slot, keeps them neutral.";
const HAND = 'The Guiding Hand - ';

// after: the quests before it, by key. season: only on the character of that PvP season; the others are in all three modes.
const QUESTS = [
  // ---- Jaeger's line to the new map
  { key: 'retreat', name: `${HAND}Failed Retreat`, trader: 'Jaeger', loyalty: 2, reward: got(28000, 275000, 0, ['CMS surgical kit', 2]),
    unlock: 'the port intercom on Shoreline, used in the Tour story chapter',
    steps: [
      step('visit', 'Go into the bed room of the first guard barracks by the Woods transit on Reserve', 'reserve', { zones: [spot('reserve', 190, -6, -213, 15)] }),
      step('visit', 'Go into the bed room of the second guard barracks, next to the first', 'reserve', { zones: [spot('reserve', 157, -6, -235, 15)] }),
      step('visit', "Walk to the Woods transit behind the barracks. You don't have to take it", 'reserve', { zones: [spot('reserve', 216, -6.3, -202.4, 5)] })] },
  { key: 'trails', name: `${HAND}Trails`, trader: 'Jaeger', after: ['retreat'], reward: got(28000, 275000, 0, ['Aquamari water bottle with filter', 3], ['Water filter', 2]),
    note: "Read each note before you walk away. If a step doesn't count, read the note again under Notes in the Handbook.",
    steps: [
      step('findQuestItem', 'Take and read the note on the body by the Shoreline transit on Lighthouse: up the slope behind the trailer, between the rocks', 'lighthouse', { zones: [spot('lighthouse', -338, 18, -166, 50)] }),
      step('findQuestItem', 'Take and read the note on the body by the Lighthouse transit on Woods: at a small camp with a tent', 'woods', { zones: [spot('woods', 496, -17, 348, 50)] }),
      step('findQuestItem', 'Take and read the note on the body by the Reserve transit on Customs: outside the closed gate, right of it, by a tree', 'customs', { zones: [spot('customs', 651, 2, 125, 25)] })] },
  { key: 'mark', name: `${HAND}The Mark`, trader: 'Jaeger', after: ['trails'], reward: got(28000, 275000, 0, ['SVT-40 rifle', 2], ['SVT-40 10-round magazine', 4], ['7.62x54R LPS ammo pack', 4]),
    note: "Jaeger trades a Killer's knife for a 6Kh5 Bayonet and two dogtags of level 15 or higher. You need three.",
    steps: [
      step('plantItem', "Stash a Killer's knife at the sandbags by Mountain Pass on Lighthouse, uphill from the lower chalet", 'lighthouse', { items: ['knife'], count: 1, zones: [spot('lighthouse', -189, 41, -64, 25)] }),
      step('plantItem', "Stash a Killer's knife beside the red sand box by Cliff Descent on Reserve, behind the radar dome", 'reserve', { items: ['knife'], count: 1, zones: [spot('reserve', -9, 21, 208, 25)] }),
      step('plantItem', "Stash a Killer's knife under the spruce across the stream from Climber's Trail on Shoreline", 'shoreline', { items: ['knife'], count: 1, zones: [spot('shoreline', -214, -1, -362, 25)] })] },
  { key: 'blind', name: `${HAND}Blind Ones`, trader: 'Jaeger', after: ['trails'], reward: got(28000, 275000, 0, ['Weapon repair kit', 1], ['Body armor repair kit', 1]),
    steps: [step('shoot', 'Kill 2 PMCs without dying, on Woods, Lighthouse or Reserve', ['woods', 'lighthouse', 'reserve'], { count: 2 })] },
  { key: 'dark', name: `${HAND}Master of The Dark`, trader: 'Jaeger', after: ['trails'], reward: got(28000, 275000, 0, ['SV-98 sniper rifle', 2], ['SV-98 10-round magazine', 4], ['7.62x54R LPS ammo pack', 4]),
    steps: [['Woods', 'woods'], ['Interchange', 'interchange'], ['Lighthouse', 'lighthouse'], ['Customs', 'customs']].map(([n, m]) => step('shoot', `Kill any 3 targets on ${n} between 22:00 and 06:00`, m, { count: 3 })) },
  { key: 'skin', name: `${HAND}In Beast's Skin`, trader: 'Jaeger', after: ['mark', 'blind', 'dark'], reward: got(0),
    steps: [step('taskStatus', 'Finish all three trials: The Mark, Blind Ones and Master of The Dark')] },
  { key: 'invitation', name: `${HAND}Invitation`, trader: 'Jaeger', after: ['skin'], reward: got(65000, 400000, 0, ['Grizzly medical kit', 2], ['Surv12 field surgical kit', 2]),
    note: 'You get out by the Transit to Woods, or by Flooded Basement once the water is let out, with no backpack on.',
    steps: [
      step('visit', 'Take the transit to End of the Line on Woods: down the bunker stairs, behind the steel door with painted signs', 'woods', { zones: [spot('woods', -268.2, 8, -411.4, 10, false)] }),
      step('findQuestItem', "Find Boris's last message, a cassette, in the small room under the railway control room", EOL),
      step('findQuestItem', 'Find the Rostekhnadzor report on the floor of the railway control room', EOL),
      step('findQuestItem', "Find TerraGroup's own data on top of the filing cabinets in the control room", EOL),
      step('visit', 'See where Povodyr held his prisoners', EOL, { optional: true }),
      step('visit', "See Povodyr's torture room", EOL, { optional: true }),
      step('findItem', 'Find a Tunnel map, which lets you go to End of the Line straight away', EOL, { optional: true }),
      step('giveQuestItem', 'Hand over the report and the data')] },
  { key: 'price', name: `${HAND}Price of Scientific Discovery`, trader: 'Jaeger', after: ['invitation'], reward: got(65000, 400000, 0, ['sicc', 1]),
    steps: [
      step('shoot', "Kill 5 of Povodyr's Followers on End of the Line. Phantoms don't count", EOL, { count: 5 }),
      step('visit', 'Go into the operating room (R8) of the lab', EOL),
      step('findQuestItem', 'Take the note beside the dead man in a white coat, through the broken window of the operating room', EOL),
      step('visit', 'Go into the lobby (G1), past the server room', EOL),
      step('visit', 'Go into the checkpoint (T1), past the armory', EOL),
      step('giveQuestItem', 'Hand over the note')] },
  { key: 'trump', name: `${HAND}Last Trump Card`, trader: 'Jaeger', after: ['price'], reward: got(65000, 0, 0, ['HK G28 rifle', 1]),
    steps: [step('visit', 'Find the lobby in front of the nuclear reactor. Guides think it is next to the checkpoint (T1)', EOL, { sure: false })] },
  { key: 'leash', name: `${HAND}Break the Leash`, trader: 'Jaeger', after: ['price'], reward: got(65000, 0, 0, ['PM II 5-25x56 scope', 1], ['PM II 1-8x24 scope', 1]),
    steps: [step('shoot', 'Kill Povodyr on End of the Line, in the living quarters upstairs', EOL, { count: 1 })] },
  { key: 'knock', name: `${HAND}Enter Without Knocking`, trader: 'Jaeger', after: ['leash'], reward: got(0),
    steps: [step('extract', "Leave End of the Line by Povodyr's Path. It uses up his Route map", EOL, { sure: false }), step('useItem', "Have Povodyr's Route map with you for that exit", EOL, { useAny: ['route'], optional: true })] },
  // ---- what the other traders want from the new map
  { key: 'junction', name: 'Junction Station', trader: 'Ragman', after: ['invitation'], reward: got(28000, 275000, 0, ['t30', 1]),
    steps: [step('findQuestItem', 'Find the NODE-3 logistics hub invoices, in raid, on the walkway by the cab of locomotive 2603 in the railway hall', EOL), step('giveQuestItem', 'Hand over the invoices')] },
  { key: 'gear', name: 'Next-Gen Gear', trader: 'Ragman', after: ['junction'], reward: got(28000, 0, 0, ['Body armor repair kit', 2]),
    note: 'Seen in a truck bed in the railway hall, a side room by the operating room, and a storeroom by the dining hall. Each takes 4 x 4 slots.',
    steps: [step('findQuestItem', 'Find the HM-v2 suit kits on End of the Line', EOL), step('giveItem', 'Hand over 4 HM-v2 suit kits', [], { items: ['suit'], count: 4, foundInRaid: true, sure: false })] },
  { key: 'risk', name: 'Risk Management', trader: 'Peacekeeper', after: ['invitation'], reward: got(28000, 0, 0, ['HK G36C rifle', 1]),
    note: 'Look in the server room (P1) and near the operating room of the lab. Each takes 4 x 4 slots.',
    steps: [step('findQuestItem', 'Find the NODE-3 servers on End of the Line', EOL), step('giveItem', 'Hand over 2 NODE-3 facility servers', [], { items: ['server'], count: 2, sure: false })] },
  { key: 'medhistory', name: 'Suspicious Med History', trader: 'Therapist', after: ['invitation'], reward: got(28000, 0, 0, ['medpack', 1]),
    note: 'They lie on the desks and shelves of the medical wing upstairs.',
    steps: [step('findQuestItem', 'Find the patient medical records on End of the Line', EOL), step('giveItem', 'Hand over 6 NODE-3 patient medical records', [], { items: ['records'], count: 6 })] },
  { key: 'recon', name: 'Strategic Reserve - Reconnaissance', trader: 'Prapor', after: ['invitation'], reward: got(28000, 0, 0, ['VSK-94 rifle', 1]),
    note: 'Look on the crates in the railway hall and in the control room. Povodyr carries one too.',
    steps: [step('findQuestItem', 'Find the Tunnel maps on End of the Line', EOL), step('giveItem', 'Hand over 3 Tunnel maps', [], { items: ['tunnel'], count: 3, sure: false })] },
  { key: 'bunker', name: 'Strategic Reserve - Bunker', trader: 'Prapor', after: ['recon'], reward: got(28000, 0, 0, ['attack', 1]),
    steps: [step('findQuestItem', 'Take the RSC-1 report from the RUAF checkpoint in the truck hall: up the metal stairs, on the desk with the laptop', EOL, { sure: false }), step('giveQuestItem', 'Hand over the report')] },
  { key: 'head', name: 'Clear Your Head', trader: 'Prapor', after: ['invitation'], unlock: "guides don't say what", reward: got(28000, 0, 0, ['RPD machine gun', 1]),
    steps: [step('shoot', "Kill 10 of Povodyr's Followers with a light machine gun", EOL, { count: 10, sure: false })] },
  { key: 'perimeter', name: 'Strategic Reserve - Securing The Perimeter', trader: 'Prapor', after: ['invitation'], unlock: "guides don't say what", reward: got(65000, 0, 0, ['RPK-16 machine gun', 1]),
    steps: [step('shoot', 'Kill 10 PMCs on End of the Line', EOL, { count: 10, sure: false })] },
  // ---- Peacekeeper's own line for the PvP season
  { key: 'peace', name: 'Peace Begins with Me', trader: 'Peacekeeper', season: 2, reward: got(8000, 0, 150, ['Colt M4A1 rifle', 1], ['STANAG 30-round magazine', 3], ['5.56x45 M855 rounds', 120]), note: NO_UN,
    steps: [step('shoot', 'Kill 5 Scavs on Ground Zero, Interchange, Streets, Customs, Woods, Shoreline or Lighthouse', ['ground-zero', 'interchange', 'streets-of-tarkov', 'customs', 'woods', 'shoreline', 'lighthouse'], { count: 5 })] },
  { key: 'cable', name: 'Lay the Cable', trader: 'Peacekeeper', season: 2, after: ['peace'], reward: got(13000, 0, 750, ['Salewa first aid kit', 2], ['Bottle of Dan Jackiel whiskey', 2]), note: `Bring four items, one for each spot, and hold still about 10 seconds there. ${NO_UN}`,
    steps: [
      step('plantItem', 'Stash an Electronics or Energy elements item in the shack of the UN lookout on Customs: on the wooded hill south of New Gas Station, toward the power pylon', 'customs', { count: 1, itemsText: 'Any Electronics or Energy elements item', zones: [spot('customs', 500, 16, 97, 40, false)] }),
      step('plantItem', 'Stash an Electronics or Energy elements item in the metal cabin at UN Checkpoint on Customs, by the filing cabinets', 'customs', { count: 1, itemsText: 'Any Electronics or Energy elements item', zones: [spot('customs', -336, 2, -86, 15)] }),
      step('plantItem', 'Stash an Electronics or Energy elements item on the white tables behind the long tent of the UN camp on Interchange', 'interchange', { count: 1, itemsText: 'Any Electronics or Energy elements item', zones: [spot('interchange', -138, 22, 238, 25)] }),
      step('plantItem', 'Stash an Electronics or Energy elements item by the open Ural truck at the Customs transit on Interchange', 'interchange', { count: 1, itemsText: 'Any Electronics or Energy elements item', zones: [spot('interchange', 280, 23, 435, 20)] })] },
  { key: 'rerouting', name: 'Rerouting...', trader: 'Peacekeeper', season: 2, after: ['cable'], reward: got(14000, 0, 1050, ['M67 hand grenade', 5], ['M18 smoke grenade (Green)', 3], ['briefcase', 1]), note: NO_UN,
    steps: [
      step('findQuestItem', "Find the UN mobile unit's reports by the two white UN cars at the Scav Bunker on Woods: on the ground, the seats or in the trunks", 'woods', { zones: [spot('woods', 220, 21, -706, 30)] }),
      step('shoot', 'Kill any 10 targets on Woods', 'woods', { count: 10 }),
      step('giveQuestItem', 'Hand over the reports')] },
  { key: 'hydra', name: 'Decapitate the Hydra', trader: 'Peacekeeper', season: 2, after: ['rerouting'], reward: got(35000, 0, 1200, ['otv', 2]),
    steps: [step('shoot', 'Kill any 3 bosses, on any map', [], { count: 3 })] },
  { key: 'inout', name: 'In and Out', trader: 'Peacekeeper', season: 2, after: ['cable'], reward: got(35000, 0, 0, ['trooper', 2]), note: 'One guide says it only comes after Rerouting.',
    steps: [
      step('plantItem', 'Stash an RB-PSP1 or RB-PSP2 key in the lockers between the PSP warehouses on Reserve', 'reserve', { items: ['psp1', 'psp2'], count: 1, zones: [spot('reserve', 82, -11, -112, 15)] }),
      step('plantItem', 'Stash an RB-PSV1 or RB-PSV2 key in the yellow forklift by the PSV2 warehouse on Reserve', 'reserve', { items: ['psv1', 'psv2'], count: 1, zones: [spot('reserve', 46, -11, -114, 20)] }),
      step('extract', 'Survive and leave Reserve by Exit to Woods', 'reserve', { zones: [spot('reserve', 37, -6, -222, 5)] }),
      step('useItem', 'Have the Minefield map (Reserve) with you for that exit', 'reserve', { useAny: ['mines'], optional: true })] },
  { key: 'disclosure', name: 'Full Disclosure', trader: 'Peacekeeper', season: 2, after: ['hydra'], reward: got(35000), note: "UN gear doesn't count.",
    steps: [['weapons', 'Weapons'], ['body armors', 'Body armors'], ['backpacks', 'Backpacks'], ['chest rigs or plate carriers', 'Chest rigs or plate carriers'], ['face masks', 'Face masks']]
      .map(([n, t]) => step('giveItem', `Hand over 10 ${n}`, [], { count: 10, foundInRaid: true, itemsText: `${t}, not UN ones` })) },
  { key: 'vanguard', name: 'Vanguard', trader: 'Peacekeeper', season: 2, after: ['disclosure'], reward: got(35000, 0, 1800, ['Intelligence folder', 1], ['Topographic survey maps', 1]),
    steps: [
      step('shoot', 'Kill 10 Scavs on Interchange or Streets', ['interchange', 'streets-of-tarkov'], { count: 10, sure: false }),
      step('shoot', 'Kill 7 Scavs on Customs', 'customs', { count: 7, sure: false }), step('shoot', 'Kill 7 Scavs on Shoreline', 'shoreline', { count: 7, sure: false })] },
  { key: 'silence', name: 'Radio Silence', trader: 'Peacekeeper', season: 2, after: ['vanguard'], reward: got(40000, 0, 1500, ['Money case', 1]), keys: [['emercom', 'interchange']],
    steps: [
      step('plantItem', 'Install a Signal Jammer behind the Cardinal complex on Streets, on an ambulance', 'streets-of-tarkov', { items: ['jammer'], count: 1, sure: false, zones: [spot('streets-of-tarkov', 99, 0, -100, 60, false)] }),
      step('plantItem', 'Install a Signal Jammer on Razvedchikov Street on Streets', 'streets-of-tarkov', { items: ['jammer'], count: 1, sure: false }),
      step('plantItem', 'Install a Signal Jammer in the EMERCOM medical unit in the mall on Interchange', 'interchange', { items: ['jammer'], count: 1, sure: false, zones: [spot('interchange', 22, 28, -112, 15, false)] }),
      step('plantItem', 'Install a Signal Jammer at the bus station by the road on Customs', 'customs', { items: ['jammer'], count: 1, sure: false, zones: [spot('customs', 238, 2, 53, 30, false)] }),
      step('plantItem', 'Install a Signal Jammer by the med lab on Customs', 'customs', { items: ['jammer'], count: 1, sure: false, zones: [spot('customs', 88, 5.7, -150, 25, false)] })] },
  { key: 'market', name: 'Reshaping the Market', trader: 'Peacekeeper', season: 2, reward: got(0), note: 'All players fill this one together, up to 8,000,000 litres. Then the season\'s flea market opens. The only reward is that.',
    steps: [step('sellItem', "Hand over full Expeditionary or Metal fuel tanks, as many as you like. They don't have to be found in raid", [], { items: ['exped', 'metal'] })] },
];
const ID = 's2:';
const isNewQuest = id => String(id || '').startsWith(ID);

// A name as it's compared: without case, signs, or a tag in brackets like "[UNTAR Control]" or "[PVP ZONE]".
const plain = s => String(s || '').toLowerCase().replace(/\[[^\]]*\]/g, ' ').replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// One quest in the shape tarkov.dev's have in the app. id(key): the id of another quest in the list.
function build(q, id, mapRef) {
  const zone = z => ({ id: `${ID}${q.key}`, map: mapRef(z.map), position: z.position, near: z.near, ...(z.sure ? {} : { sure: false }) });
  const ref = k => (ITEMS[k] ? item(k) : { id: null, name: k, shortName: '' });
  return {
    id: `${ID}${q.key}`, name: q.name, normalizedName: plain(q.name).replace(/ /g, '-'), byHand: true, note: q.note || null,
    trader: { id: TRADERS[q.trader], name: q.trader, normalizedName: q.trader.toLowerCase() },
    // The wiki's own search: it finds the page whatever it ends up being called.
    wikiLink: `https://escapefromtarkov.fandom.com/wiki/Special:Search?query=${encodeURIComponent(q.name)}`,
    minPlayerLevel: 0, factionName: 'Any', kappaRequired: false, lightkeeperRequired: false, restartable: false, experience: q.reward.experience, map: null,
    taskRequirements: (q.after || []).map(k => ({ task: { id: id(k) }, status: ['complete'] })),
    traderRequirements: q.loyalty ? [{ trader: q.trader, type: 'level', compare: '>=', value: q.loyalty }] : [],
    hiddenUnlock: !!q.unlock, ...(q.unlock ? { unlock: q.unlock } : {}),
    neededKeys: (q.keys || []).map(([k, m]) => ({ keys: [item(k)], map: mapRef(m) })),
    rewards: { items: q.reward.items.map(([k, count]) => (k === RUB ? { id: RUB, name: 'Roubles', shortName: 'RUB', count } : k === EUR ? { id: EUR, name: 'Euros', shortName: 'EUR', count } : { ...ref(k), count })), standing: [], offers: [], skills: [], traders: [], crafts: [] },
    objectives: q.steps.map((s, i) => ({
      ...s, id: `${ID}${q.key}:${i}`, optional: !!s.optional, maps: s.maps.map(mapRef),
      ...(s.items ? { items: s.items.map(item) } : {}), ...(s.useAny ? { useAny: s.useAny.map(item) } : {}), ...(s.zones ? { zones: s.zones.map(zone) } : {}),
    })),
  };
}

// tarkov.dev's quests for one character, with the ones above it doesn't have yet. maps: its maps, for their ids.
// season: the PvP season running on this character, or null. Returns { tasks, moved }: moved is { ours: theirs } for
// every quest tarkov.dev has by now, so progress on ours can go over.
function withNewQuests(tasks, { maps = [], season = null } = {}) {
  const byName = new Map(tasks.map(t => [`${plain(t.name)}|${String(t.trader?.name || '').toLowerCase()}`, t]));
  const real = q => byName.get(`${plain(q.name)}|${q.trader.toLowerCase()}`);
  const byMap = new Map(maps.map(m => [m.normalizedName, m]));
  const mapRef = n => ({ id: byMap.get(n)?.id || n, name: byMap.get(n)?.name || n, normalizedName: n });
  const moved = {}, add = [];
  const id = key => real(QUESTS.find(q => q.key === key))?.id || `${ID}${key}`;
  for (const q of QUESTS) {
    if (real(q)) moved[`${ID}${q.key}`] = real(q).id;
    else if (!q.season || q.season === season) add.push(build(q, id, mapRef));
  }
  return { tasks: add.length ? [...tasks, ...add] : tasks, moved };
}

module.exports = { QUESTS, withNewQuests, isNewQuest, plain };
