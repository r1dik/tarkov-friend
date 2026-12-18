'use strict';
// Small, realistic stand-ins for tarkov.dev GraphQL answers, shaped like the real schema.
const customs = { id: '56f40101d2720b2a4d8b45d6', normalizedName: 'customs' };
const woods = { id: '5704e3c2d2720bac5b8b4567', normalizedName: 'woods' };

const tasks = [
  {
    id: '5936d90786f7742b1420ba5b', name: 'Debut', normalizedName: 'debut', wikiLink: 'https://escapefromtarkov.fandom.com/wiki/Debut',
    minPlayerLevel: 1, experience: 1700, kappaRequired: true, lightkeeperRequired: false, factionName: 'Any',
    startMessageId: '5936d90786f7742b1420ba5b description', successMessageId: '5936d90786f7742b1420ba5b successMessageText', failMessageId: '5936d90786f7742b1420ba5b failMessageText',
    trader: { id: '54cb50c76803fa8b248b4571', name: 'Prapor', normalizedName: 'prapor' }, map: null, taskRequirements: [],
    objectives: [
      { id: 'o1', type: 'shoot', description: 'Eliminate Scavs all over the Tarkov territory', optional: false, maps: [], count: 5, targetNames: ['Scav'], zoneNames: [], zones: [] },
      { id: 'o2', type: 'giveItem', description: 'Hand over 2 MP-133 shotguns', optional: false, maps: [], count: 2, foundInRaid: false, items: [{ id: 'x', name: 'MP-133', shortName: 'MP-133' }], zones: [] },
    ],
  },
  {
    id: '59674cd986f7744ab26e32f2', name: 'Shootout Picnic', normalizedName: 'shootout-picnic', wikiLink: null,
    minPlayerLevel: 3, experience: 3000, kappaRequired: true, lightkeeperRequired: false, factionName: 'Any',
    trader: { id: '58330581ace78e27b8b10cee', name: 'Skier', normalizedName: 'skier' }, map: woods,
    taskRequirements: [{ task: { id: '5936d90786f7742b1420ba5b' }, status: ['complete'] }],
    objectives: [{ id: 'o3', type: 'shoot', description: 'Eliminate Scavs on Woods', optional: false, maps: [woods], count: 15, targetNames: ['Scav'], zoneNames: [], zones: [] }],
  },
  {
    id: '5967733e86f774602332fc84', name: 'Shortage', normalizedName: 'shortage', wikiLink: null,
    minPlayerLevel: 1, experience: 1000, kappaRequired: true, lightkeeperRequired: false, factionName: 'Any',
    trader: { id: '54cb57776803fa99248b456e', name: 'Therapist', normalizedName: 'therapist' }, map: null, taskRequirements: [],
    objectives: [{ id: 'o4', type: 'giveItem', description: 'Find 3 Salewa first aid kits in raid', optional: false, maps: [], count: 3, foundInRaid: true, items: [{ id: 's', name: 'Salewa first aid kit', shortName: 'Salewa' }], zones: [] }],
  },
  {
    id: '5967530a86f77462ba22226b', name: 'Bad Rep Evidence', normalizedName: 'bad-rep-evidence', wikiLink: null,
    minPlayerLevel: 1, experience: 2000, kappaRequired: true, lightkeeperRequired: false, factionName: 'Any',
    trader: { id: '54cb50c76803fa8b248b4571', name: 'Prapor', normalizedName: 'prapor' }, map: customs, taskRequirements: [],
    objectives: [
      { id: 'o5', type: 'findQuestItem', description: 'Obtain Secure Folder 0031 on Customs', optional: false, maps: [customs], count: 1,
        questItem: { id: 'q1', name: 'Secure Folder 0031', shortName: 'Folder' },
        possibleLocations: [{ map: customs, positions: [{ x: 196.4, y: 1.2, z: -153.3 }] }], zones: [] },
      { id: 'o6', type: 'visit', description: 'Locate the dorm room 214', optional: false, maps: [customs],
        zones: [{ id: 'z1', map: customs, position: { x: 182.1, y: 3.9, z: 153.7 } }] },
    ],
  },
];

const maps = [
  { id: customs.id, name: 'Customs', normalizedName: 'customs', nameId: 'bigmap', raidDuration: 40, players: '10-14',
    extracts: [{ id: 'e1', name: 'ZB-1011', faction: 'pmc', position: { x: 600.5, y: 0, z: -125.1 } }, { id: 'e2', name: 'Crossroads', faction: 'shared', position: { x: -330, y: 0, z: -90 } }],
    transits: [{ id: 't1', description: 'Transit to Factory', position: { x: 40, y: 0, z: -170 } }] },
  { id: woods.id, name: 'Woods', normalizedName: 'woods', nameId: 'Woods', raidDuration: 45, players: '10-14', extracts: [], transits: [] },
  { id: '55f2d3fd4bdc2d5f408b4567', name: 'Factory', normalizedName: 'factory', nameId: 'factory4_day', raidDuration: 20, players: '5-6', extracts: [], transits: [] },
];

const items = [
  { id: '5c0530ee86f774697952d952', name: 'LEDX Skin Transilluminator', shortName: 'LEDX', normalizedName: 'ledx-skin-transilluminator', basePrice: 286000, width: 1, height: 1, types: ['meds', 'barter'],
    avg24hPrice: 940000, lastLowPrice: 899999, low24hPrice: 870000, changeLast48hPercent: -2.5, lastOfferCount: 210, iconLink: 'https://assets.tarkov.dev/ledx-icon.webp', wikiLink: 'https://escapefromtarkov.fandom.com/wiki/LEDX',
    sellFor: [{ price: 899999, priceRUB: 899999, currency: 'RUB', vendor: { name: 'Flea Market', normalizedName: 'flea-market' } }, { price: 171600, priceRUB: 171600, currency: 'RUB', vendor: { name: 'Therapist', normalizedName: 'therapist' } }],
    buyFor: [{ price: 940000, priceRUB: 940000, currency: 'RUB', vendor: { name: 'Flea Market', normalizedName: 'flea-market' } }] },
  { id: '5d235bb686f77443f4331278', name: 'SICC organizational pouch', shortName: 'SICC', normalizedName: 'sicc-organizational-pouch', basePrice: 360000, width: 1, height: 2, types: ['container', 'noFlea'],
    avg24hPrice: null, lastLowPrice: null, low24hPrice: null, changeLast48hPercent: null, lastOfferCount: 0, iconLink: null, wikiLink: null,
    sellFor: [{ price: 216000, priceRUB: 216000, currency: 'RUB', vendor: { name: 'Therapist', normalizedName: 'therapist' } }, { price: 180000, priceRUB: 180000, currency: 'RUB', vendor: { name: 'Mechanic', normalizedName: 'mechanic' } }],
    buyFor: [{ price: 2350, priceRUB: 323125, currency: 'USD', vendor: { name: 'Peacekeeper', normalizedName: 'peacekeeper', minTraderLevel: 2 } }] },
  { id: '59faff1d86f7746c51718c9c', name: 'Physical Bitcoin', shortName: '0.2BTC', normalizedName: 'physical-bitcoin', basePrice: 100000, width: 1, height: 1, types: ['barter'],
    avg24hPrice: 260000, lastLowPrice: 255000, low24hPrice: 250000, changeLast48hPercent: 1.2, lastOfferCount: 400, iconLink: null, wikiLink: null,
    sellFor: [{ price: 255000, priceRUB: 255000, currency: 'RUB', vendor: { name: 'Flea Market', normalizedName: 'flea-market' } }, { price: 297000, priceRUB: 297000, currency: 'RUB', vendor: { name: 'Therapist', normalizedName: 'therapist' } }],
    buyFor: [] },
  { id: 'm855a1', name: '5.56x45mm M855A1', shortName: 'M855A1', normalizedName: '556x45mm-m855a1', basePrice: 900, width: 1, height: 1, types: ['ammo'],
    avg24hPrice: 1300, lastLowPrice: 1250, low24hPrice: 1200, changeLast48hPercent: 0, lastOfferCount: 50, iconLink: null, wikiLink: null,
    sellFor: [], buyFor: [{ price: 9, priceRUB: 1100, currency: 'USD', vendor: { name: 'Peacekeeper', normalizedName: 'peacekeeper', minTraderLevel: 3 } }],
    properties: { __typename: 'ItemPropertiesAmmo', caliber: 'Caliber556x45NATO', damage: 49, projectileCount: 1, penetrationPower: 44, armorDamage: 47, fragmentationChance: 0.44, initialSpeed: 945, tracer: false, ammoType: 'bullet' } },
  { id: 'ps556', name: '5.56x45mm FMJ', shortName: 'FMJ', normalizedName: '556x45mm-fmj', basePrice: 200, width: 1, height: 1, types: ['ammo'],
    avg24hPrice: 300, lastLowPrice: 280, low24hPrice: 260, changeLast48hPercent: 0, lastOfferCount: 50, iconLink: null, wikiLink: null,
    sellFor: [], buyFor: [{ price: 120, priceRUB: 120, currency: 'RUB', vendor: { name: 'Prapor', normalizedName: 'prapor', minTraderLevel: 1 } }],
    properties: { __typename: 'ItemPropertiesAmmo', caliber: 'Caliber556x45NATO', damage: 57, projectileCount: 1, penetrationPower: 23, armorDamage: 33, fragmentationChance: 0.4, initialSpeed: 957, tracer: false, ammoType: 'bullet' } },
  { id: 'rgd5', name: 'RGD-5 hand grenade', shortName: 'RGD-5', normalizedName: 'rgd-5', basePrice: 9000, width: 1, height: 1, types: ['grenade'],
    avg24hPrice: 12000, lastLowPrice: 11000, low24hPrice: 10000, changeLast48hPercent: 0, lastOfferCount: 50, iconLink: null, wikiLink: null, sellFor: [], buyFor: [], properties: { __typename: 'ItemPropertiesGrenade' } },
];

const fleaMarket = { minPlayerLevel: 15, enabled: true, sellOfferFeeRate: 0.03, sellRequirementFeeRate: 0.03 };

const hideoutStations = [
  { id: 'st-med', name: 'Medstation', normalizedName: 'medstation', levels: [
    { level: 1, constructionTime: 0, itemRequirements: [{ item: { id: '5c0530ee86f774697952d952' }, count: 1 }], traderRequirements: [], skillRequirements: [], stationLevelRequirements: [] },
    { level: 2, constructionTime: 7200, itemRequirements: [{ item: { id: '59faff1d86f7746c51718c9c' }, count: 2 }], traderRequirements: [{ trader: { id: 't', name: 'Therapist' }, value: 2 }], skillRequirements: [], stationLevelRequirements: [{ station: { id: 'st-intel', name: 'Intelligence Center' }, level: 1 }] },
  ] },
  { id: 'st-intel', name: 'Intelligence Center', normalizedName: 'intelligence-center', levels: [
    { level: 1, constructionTime: 3600, itemRequirements: [{ item: { id: '59faff1d86f7746c51718c9c' }, count: 1 }], traderRequirements: [], skillRequirements: [{ skill: { name: 'Attention' }, level: 3 }], stationLevelRequirements: [] },
    { level: 2, constructionTime: 3600, itemRequirements: [], traderRequirements: [], skillRequirements: [], stationLevelRequirements: [] },
    { level: 3, constructionTime: 3600, itemRequirements: [{ item: { id: '5c0530ee86f774697952d952' }, count: 3 }], traderRequirements: [], skillRequirements: [], stationLevelRequirements: [] },
  ] },
];

function makeFetch({ failHosts = [], calls = [] } = {}) {
  const metaJson = require('./maps-meta.json');
  return async (url, opts = {}) => {
    calls.push(url);
    const host = new URL(url).host;
    if (failHosts.includes(host)) throw new Error(`fetch failed (${host})`);
    let data;
    if (url.includes('api.tarkov.dev/graphql')) {
      const { query, variables } = JSON.parse(opts.body);
      if (/^query Tasks/.test(query)) data = { data: { tasks: variables.mode === 'pve' ? tasks.slice(0, 2) : tasks } };
      else if (/^query Maps/.test(query)) data = { data: { maps } };
      else if (/^query Items/.test(query)) data = { data: { items, fleaMarket } };
      else if (/^query TarkovFriendStations/.test(query)) data = { data: { hideoutStations } };
      else if (/^query TarkovFriendTrades/.test(query)) data = { data: trades };
      else return { ok: false, status: 400, json: async () => ({}), text: async () => '{}' };
    } else if (url.includes('maps.json')) data = metaJson;
    else return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' };
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(data)), text: async () => JSON.stringify(data) };
  };
}

// Two crafts at the Medstation and one Peacekeeper barter (5.56 FMJ and a Salewa-free trade).
const trades = {
  crafts: [
    { id: 'c1', level: 1, duration: 3600, station: { id: 'st-med', name: 'Medstation' }, taskUnlock: null,
      requiredItems: [{ item: { id: '59faff1d86f7746c51718c9c' }, count: 1, attributes: [] }, { item: { id: '5d235bb686f77443f4331278' }, count: 1, attributes: [{ type: 'tool', name: 'tool', value: 'true' }] }],
      rewardItems: [{ item: { id: '5c0530ee86f774697952d952' }, count: 1 }] },
    { id: 'c2', level: 2, duration: 7200, station: { id: 'st-med', name: 'Medstation' }, taskUnlock: null,
      requiredItems: [{ item: { id: 'ps556' }, count: 10, attributes: [] }], rewardItems: [{ item: { id: 'm855a1' }, count: 5 }] },
  ],
  barters: [
    { id: 'b1', level: 2, buyLimit: 5, trader: { id: 'tr-pk', name: 'Peacekeeper' }, taskUnlock: { id: 't1', name: 'Debut' },
      requiredItems: [{ item: { id: '59faff1d86f7746c51718c9c' }, count: 1 }], rewardItems: [{ item: { id: '5c0530ee86f774697952d952' }, count: 1 }] },
  ],
  traders: [{ id: 'tr-pk', name: 'Peacekeeper', normalizedName: 'peacekeeper', levels: [{ level: 1 }, { level: 2 }, { level: 3 }, { level: 4 }] }],
};

module.exports = { tasks, maps, items, fleaMarket, hideoutStations, trades, makeFetch };
