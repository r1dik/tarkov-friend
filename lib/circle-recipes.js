'use strict';
// The cultist circle's fixed offerings: put exactly these in and the result is known, whatever they're worth.
// No official list exists. Written from what players' lists agree on (Dec 28-29 2026, looked for new ones Dec 29: none): the open-source calculator behind
// cultistcircle.com (github.com/Wilsman/cultist-circle, MIT), tarkov.aquapado.com, norvinsk.net and raidsignal.com. `unsure`
// says what they don't agree on, or what only one of them has. Ids are tarkov.dev's.
// in/out: [[item id, count]]. pool: { pick, of } = that many out of these, repeats possible. or: other results it can give instead.
// min: how long it takes in minutes. repeat: works every time; the rest work once. Of the nine here with repeat, six have it on
// every list; the other three say in `unsure` why they might not.
const H = 66, LONG = 666, HALF = 11.1; // 1 h 6 min, 11 h 6 min, 11 min 6 s
const f = (id, out, more = {}) => ({ group: 'figurine', in: [[id, 1]], out, min: H, ...more });
const o = (id, out, more = {}) => ({ group: 'item', in: [[id, 1]], out, min: H, ...more });
const one = id => [[id, 1]];
const RED = '5df8a6a186f77412640e2e80', SILVER = '5df8a72c86f77412640e2e83', VIOLET = '5df8a77486f77412672a1e3f';
const NAILHEAD = '679b9cce4e4ed4b3b40ae5c5', XENO = '679b9d55708cfcb2060b9ae3', POINTY = '679b9d6390622daf9708da76', PETYA = '679b9d43597ba2ed120c3d44', COUNT = '679b9d4b3374fb14f40efe6d';
const WEDGE = '6ad9cf0b5394c084310cac90', BD_LEAD = '6ad9cce9e1f879d17605ca33', BD_OP = '6ad9cd192b8132e9720f993a';
const HALF_L = '68f11adfcd0babab2c0fb003', HALF_R = '68f119c6121d878a2303eee3', BTC = '59faff1d86f7746c51718c9c';
const CULTIST = '655c669103999d3c810c025b', DEDMOROZ = '655c67ab0d37ca5135388f4b', PATE = '69774bb0a247161ff1068335', DUCK = '697cddb414e932098005748d';
const PUMPKIN = '59ef13ca86f77445fd0e2483', DUMBBELL = '6937edb912d456a817083e82', KIT = '6a3d38063357ef2b260d1891', MODEL = '6a4ff1e23e95f68a650fcb13';

const RECIPES = [
  // things to find or buy
  o('5c0530ee86f774697952d952', one('6389c8c5dbfd5e4b95197e6b'), { min: LONG }), // LEDX -> blue folders
  o(BTC, [['5e2aedd986f7746d404f3aa4', 2], ['5c12620d86f7743f8b198b72', 2]], { min: LONG }), // Bitcoin -> 2 GreenBat, 2 Tetriz
  o('6638a5474e92f038531e210e', [['6638a5474e92f038531e210e', 1], ['5c94bbff86f7747ee735c08f', 1]]), // cat hologram -> itself, Labs card
  o('679b992329acd1f2f60985a5', one('679b9819a2f2dd4da9023512')), // Labrys notes -> Labrys card
  o('5d03794386f77420415576f5', one('6939948dc2ceb9acd7082eb2')), // 6-STEN battery -> Old house toilet key
  o('6582dbf0b8d7830efc45016f', one('5d1b376e86f774252519444e')), // Relaxation room key -> moonshine
  o('590c695186f7741e566b64a2', one('5fca138c2a7b221b2852a5c6')), // Augmentin -> xTG-12
  o('5c13cd2486f774072c757944', one('62a0a098de7ac8199358053b')), // soap -> awl
  o('5a0c27731526d80618476ac4', [['5d1b392c86f77425243e98fe', 2]]), // Zarya -> 2 light bulbs
  o('5448fee04bdc2dbc018b4567', one('5e2af47786f7746d404f3aaa')), // water -> fleece
  o('590c5c9f86f77477c91c36e7', one('590c5bbd86f774785762df04')), // WD-40 400 -> 100
  o('5aa2b986e5b5b00014028f4c', one('62a091170b9d3c46de5b6cf2')), // Dundukk glasses -> parrot
  o('6937ecf8628ee476240c07cb', one('62a09cfe4f842e1bd12da3e4')), // Tigzresq splint -> golden egg
  o('6937f02dfd6488bb27024839', [['63a39ce4cd6db0635c1975fa', 1], ['620109578d82e67e7911abf2', 1], ['5d403f9186f7743cac3f229b', 1]]), // Domontovich ushanka
  o('69398e94ca94fd2877039504', [['5c06c6a80db834001b735491', 1], ['60a7acf20c5cb24b01346648', 1], ['59e7708286f7742cbd762753', 2], ['60bf74184a63fc79b60c57f6', 1]], // Nut Sack
    { or: [[['5c06c6a80db834001b735491', 1], ['60a7acf20c5cb24b01346648', 1], ['59e7708286f7742cbd762753', 1], ['5aa2b9ede5b5b000137b758b', 1], ['60bf74184a63fc79b60c57f6', 1]]] }),
  { group: 'item', in: [[PATE, 5]], out: one(DUCK), min: H },
  { group: 'item', in: [['6a461aed7391ab085a093760', 5]], out: one('6a3563dacdaebb512e0a009c'), min: 356, unsure: 'From season 1. Players say only the tags from launcher codes worked, and that it has stopped.' }, // Ferrum tags

  // figurines
  f('68f25c64b2b53abd200b954f', one('5bc9be8fd4351e00334cae6e')), // Prapor -> tea
  f('68f25ce9b2b53abd200b9551', one('544fb45d4bdc2dee738b4568')), // Therapist -> Salewa
  f('68f25da3b84c6e1f8a09cffb', [['68f25da3b84c6e1f8a09cffb', 3]]), // Fence -> 3 Fence
  f('68f25eba19a2b503d70dc28f', [['5b4329075acfc400153b78ff', 1], ['56742c324bdc2d150f8b456d', 1]]), // Skier
  f('68f25eef19a2b503d70dc291', [['5ab8e4ed86f7742d8e50c7fa', 2]], { or: [[['5ab8e4ed86f7742d8e50c7fa', 1], ['5aa7d03ae5b5b00016327db5', 1]]], unsure: 'Every guide has two MF-UNTAR armors; two lists say it can also be one armor and the UNTAR helmet.' }), // Peacekeeper
  f('68f25f1201fb9de974058be4', [['57347c77245977448d35f6e2', 2], ['544fb5454bdc2df8738b456a', 1]]), // Mechanic
  f('68f25f3a5d977110860c3350', [], { pool: { pick: 4, of: ['5ab8f85d86f7745cd93a1cf5', '5aa2b923e5b5b000137b7589', '5aa2b9aee5b5b00015693121', '5ab8f4ff86f77431c60d91ba'] } }), // Ragman
  f('68f25faa22c8979ee308f4da', [['60db29ce99594040e04c4a27', 1], ['635a758bfefc88a93f021b8a', 1]]), // Jaeger
  f('68f25fdf928cd23ddf0471fb', one('64d0b40fbe2eed70e254e2d4')), // Lightkeeper -> amulet
  f('68f2608301fb9de974058be6', one('5d0379a886f77420407aa271')), // BTR -> 30 mm shell
  f('68f260d7b84c6e1f8a09cffd', one('59e3658a86f7741776641ac4')), // Hideout Cat -> cat
  f('68f26124b84c6e1f8a09cfff', [], { pool: { pick: 5, of: ['59e7635f86f7742cbf2c1095', '5bfd297f0db834001a669119', '5bf3e03b0db834001d2c4a9c', '59e7643b86f7742cbf2c109a', '5645bc214bdc2d363b8b4571'] } }), // Walking Tank
  f('68f261f6928cd23ddf0471fd', [['664d3ddfdda2e85aca370d75', 1], ['675aaab74bca0b001d02f356', 1], ['5e54f62086f774219b0f1937', 1]]), // Mastichin
  f('690c70a2a1461a01d605a1bd', [['690c70a2a1461a01d605a1bd', 1], ['572b7d8524597762b472f9d1', 1]]), // Elvisvista
  f(BD_OP, one('68a602cbfb13db424b090c13')),
  f(BD_LEAD, one('68a60485d6099c8c630d7c85')),
  f(WEDGE, one('69f07893e761ac1c200ae15b')),
  { group: 'figurine', in: [[WEDGE, 1], [BD_LEAD, 1], [BD_OP, 1]], out: [['617aa4dd8166f034d57de9c5', 4], ['6a8c4c7999baf8bd5802f7fe', 1]], min: H },
  f('66572c82ad599021091c6118', [['5c0e874186f7745dc7616606', 1], ['5c0e842486f77443a74d2976', 1]]), // Killa
  f('66572cbdad599021091c611a', one('60a7ad3a0c5cb24b0134664a'), { or: [one('60a7ad2a2198820d95707a2e')] }), // Tagilla
  f('66572be36a723f7f005a066e', one('5b3b713c5acfc4330140bd8d')), // Reshala
  f('66572b8d80b1cd4b6a67847f', [], { pool: { pick: 2, of: ['5bc9b9ecd4351e3bac122519', '62a09dd4621468534a797ac7'] } }), // Den
  f('655c66e40b2de553b618d4b8', [['5d40407c86f774318526545a', 3]]), // Mutkevich
  f('655c673673a43e23e857aebd', [], { pool: { pick: 2, of: ['56e335e4d2720b6c058b456d', '572b7adb24597762ae139821'] } }), // Scav
  f('655c67782a1356436041c9c5', [['5ed5166ad380ab312177c100', 1], ['59e3577886f774176a362503', 1]]), // Ryzhy
  f('655c652d60d0ac437100fed7', one('590c657e86f77412b013051d')), // BEAR
  f('655c663a6689c676ce57af85', one('5c0e655586f774045612eeb2')), // USEC
  f(CULTIST, one('635267ab3c89e2112001f826')),
  { group: 'figurine', in: [[CULTIST, 5]], out: one('5fc64ea372b0dd78d51159dc'), min: LONG },
  f(NAILHEAD, one('590c31c586f774245e3141b2')),
  f(XENO, one('590c346786f77423e50ed342')),
  f(POINTY, one('64d4b23dc1b37504b41ac2b6')),
  f(PETYA, one('62a09e974f842e1bd12da3f0')),
  f(COUNT, one('5b4335ba86f7744d2837a264')),
  { group: 'figurine', in: [[NAILHEAD, 1], [XENO, 1], [POINTY, 1], [PETYA, 1], [COUNT, 1]], out: one('67ea616a74f765cefd009fb7'), min: H },
  f(DUCK, [[PATE, 5]], { unsure: 'Only players\' calculators list it, one of them for PvP only.' }),

  // holiday items
  { group: 'holiday', in: one(DEDMOROZ), out: one('61b9e1aaef9a1b5d6a79899a'), min: H },
  { group: 'holiday', in: one(RED), out: one(SILVER), min: H },
  { group: 'holiday', in: one(SILVER), out: one(VIOLET), min: H },
  { group: 'holiday', in: one(VIOLET), out: one(RED), min: H },
  { group: 'holiday', in: [[RED, 1], [SILVER, 1], [VIOLET, 1]], out: [[DEDMOROZ, 2]], min: H },
  { group: 'holiday', in: one('634959225289190e5e773b3b'), out: one(PUMPKIN), min: H },
  { group: 'holiday', in: one(PUMPKIN), out: [], text: 'Random food and drinks', min: H, unsure: 'Not on every list, and what you get is random.' },

  // secure containers
  { group: 'container', in: one('665ee77ccf2d642e98220bca'), out: one('5857a8bc2459772bad15db29'), min: 6, names: { '665ee77ccf2d642e98220bca': 'Gamma (The Unheard Edition)', '5857a8bc2459772bad15db29': 'Gamma (Edge of Darkness Edition)' } },
  { group: 'container', in: one('5c093ca986f7740a1867ab12'), out: one('676008db84e242067d0dc4c9'), min: H },
  { group: 'container', in: one('68f117b8121d878a2303eee0'), out: one('68f117b8121d878a2303eee0'), min: H, repeat: true },

  // the rest of the ones that work every time
  { group: 'repeat', in: one(HALF_L), out: one(HALF_R), min: HALF, repeat: true },
  { group: 'repeat', in: one(HALF_R), out: one(HALF_L), min: HALF, repeat: true },
  { group: 'repeat', in: [[HALF_L, 1], [HALF_R, 1]], out: one(BTC), min: HALF, repeat: true },
  { group: 'repeat', in: [['68f26063b2b53abd200b9553', 5]], out: [], text: 'One random item from the Arena battle pass', min: LONG, repeat: true }, // Ref
  { group: 'repeat', in: one('6841b6b674a3c16f5e03d653'), out: one('6841b6b674a3c16f5e03d653'), min: H, repeat: true }, // PMC Origins
  { group: 'repeat', in: one(DUMBBELL), out: one(DUMBBELL), min: H, repeat: true, unsure: 'Three guides say it works every time, two lists say once.' },
  { group: 'repeat', in: one(KIT), out: one(MODEL), min: 366.1, repeat: true, unsure: 'New: two lists have it, and no player has confirmed it yet.' },
  { group: 'repeat', in: one(MODEL), out: one(KIT), min: 966.1, repeat: true, unsure: 'New: two lists have it, and no player has confirmed it yet.' },
];

// Things players say the circle won't take (the same calculator's list), besides money, ammo and quest items.
const REFUSED = new Set(`5d1b36a186f7742523398433 5d1b371186f774253763a656 5449016a4bdc2d6f028b456f 5696686a4bdc2da3298b456a 569668774bdc2da2298b4568
5d235b4d86f7742e017bc88a 666b11055a706400b717cfa5 61605e13ffa6e502ac5e7eef 62e910aaf957f2915e0a5e36 6655e35b6bc645cb7b059912 65ddcc9cfa85b9f17d0dfb07
66d9f7256916142b3b02276e 66d9f8744827a77e870ecaf1 5ac78a9b86f7741cca0bbd8d 66d9f7e7099cf6adcc07a369 64d0b40fbe2eed70e254e2d4 67d2c2aec4d4d19af00f9ba8
6034d103ca006d2dca39b3f0 6038d614d10cbf667352dd44 5c0e774286f77468413cc5b2 59e763f286f7742ee57895da 5ab8ebf186f7742d8b372e80 5df8a4d786f77412672a1e3b
656e0436d44a1bb4220303a0 5f5e46b96bdad616ad46d613 6034d2d697633951dc245ea6 67458730df3c1da90b0b052b 61b9e1aaef9a1b5d6a79899a
66d98233302686954b0c6f81 66d9f1abb16d9aacf5068468 675ea3d6312c0a5c4e04e317 67409848d0b2f8eb9b034db9 67408903268737ef6908d432 6740987b89d5e1ddc603f4f0
67449b6c89d5e1ddc603f504 679baa2c61f588ae2b062a24 679baa4f59b8961f370dd683 679baa5a59b8961f370dd685 679baa9091966fe40408f149 679b946f90622daf9708da6d
679b94734e9ca6b3d80586a7 679b9477708cfcb2060b9ade 679b944d597ba2ed120c3d3c 6ad9d46e5301ed3de9046687 67d3ed3271c17ff82e0a5b0b 6889e4cd3ff7e9cfbc0c507c
6526909b539ee574cb624991 6900a54ae85e475e590c96be 67c031b79320f644db06f456 68e95f4fa4a577e907015787 68e960db934bf7b02d005dab 68e63b56ad8cba49190ea529
68e9654d72488961110dbf69 67ee7680562d5057e60ccc3a 68e95d71a3d110355b03e529 693bfb50d5c25889e701d444 6819f8df28294ec0730db6b4 69a0174087a75d2cbd0842e8
6ac4cfbc99bdd7779608792f 6ac4d528d8aa0d51df01995c 6acc4af5ada0d6309902b049 6b0c1d4a64f2b83e5e03d3f8 6b1ee1fec5f32a044908fe95 679b992329acd1f2f60985a5 6acc4e8fada0d6309902b04d 6acc4c757587fb38c508c5fa`.split(/\s+/));

// Sets with guns that players put in and got the timer for, before update 1.4 unless `since` says otherwise. TRIED_BASE: what
// tarkov.dev listed each at then; if that has changed since, the set no longer counts as tried. reaches: the least it was worth.
const MP5 = '59411aa786f7747aeb37f9a5', MP5SD = '59411abb86f77478f702b5d2', MP5K = '5d3f06c886f7743bb5318c6a', DIARY = '590c645c86f77412b01304d9';
const STM9 = '60479c3f420fac5ebc199f86', SAIGA9 = '5a13df5286f774032f5454a0', G28 = '6193e5f3aa34a3034236bdb3';
const ADAR_PK06 = '707265736574000000000072';
const TRIED = [
  // Dec 29 2026, on update 1.4: gave the 6 hour timer as well as the 14 hour one, and 6 hours takes 400,000. Listed it's
  // 136,195, twice that is 272,390: only counting a part on a part three times gets it there.
  { items: [[ADAR_PK06, 1]], reaches: 400000, since: '1.4' },
  { items: [[MP5, 5]], reaches: 400000 },
  { items: [[MP5, 4], [DIARY, 1]], reaches: 400000 },
  { items: [[MP5SD, 2], [DIARY, 1]], reaches: 400000 },
  { items: [[STM9, 4], [SAIGA9, 1]], reaches: 400000 },
  { items: [[G28, 1]], reaches: 400000 },
  { items: [[STM9, 3], [SAIGA9, 1]], reaches: 350001 },
  { items: [[MP5SD, 2], [MP5K, 1]], reaches: 350001 },
];
const TRIED_BASE = { [ADAR_PK06]: 136195, [MP5]: 41548, [MP5SD]: 73613, [MP5K]: 24670, [STM9]: 49180, [SAIGA9]: 18781, [G28]: 163790, [DIARY]: 58000 };

// A recipe's own name in the saved ticks: what goes in, so it stays the same when the list changes.
const keyOf = r => r.in.map(([id, n]) => `${id}x${n}`).sort().join('+');
// The ones that can be ticked as done.
const ONE_TIME = new Set(RECIPES.filter(r => !r.repeat).map(keyOf));

module.exports = { keyOf, ONE_TIME, RECIPES, REFUSED, TRIED, TRIED_BASE };
