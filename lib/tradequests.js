'use strict';
// Which quests open a craft or a barter. tarkov.dev names one quest per trade, and misses some: it leaves out a quest
// when the trade is a gun sold as a build, when its own check found the trade open, or when the game mode's quest list
// doesn't have the quest yet. The quests' own rewards say what each opens, so they are read here too.
// Each trade gets quests: [{ id, name, start }] (any one of them opens it; start: taking the quest is enough) and,
// where that can't be settled, maybeQuest: { name, listed } (shown, but the trade still counts as open).

// Crafts tarkov.dev shows as open to everyone (Jan 1 2027) that two other sources put behind a quest: the wiki and Tarkov
// Market for the first, tarkov.dev's own season list and player guides for the rest. By craft id.
const CRAFT_QUESTS = {
  '6671d4fef3bee343f5000703': { name: 'Thirsty - Secrets', note: 'open from the start with Edge of Darkness' }, // 2A2-(b-TG)
  '5ee4a093a297eb185236194f': { name: 'Snatch' }, // UHF RFID Reader
  '6399c421d65735732c6ba765': { name: 'To the Light - Getting Acquainted' }, // DSP radio transmitter
  '67da02e9078f1947650d7bb8': { name: 'To the Light - The Other Side' }, // Blue Folders
  // The Christmas Tree of 2026: three of its quests open crafts.
  ...Object.fromEntries(['5e0756095a20a05b76027357', '6b2d237e72ddc62f48096743', '6589756f5c4f0642a502d54d', '5e0755b97f8ea74cc332bf78', '5fe338e364adb27bb90594be',
    '61b9da6a66f37641c8240014', '6b2d178591c6f6717d0a676c', '658976555aa97f488d096ca7', '61b9da10695bdc188002db3a', '5fe3394e8a67d12f5f24c8e0',
    '5e0758f99694354c4d2bfd47', '61b9da93e7304721fe66ab53', '5e0759e73c392e0367260488'].map(id => [id, { name: 'Cheer Up' }])),
  '6b2cf73db00eb296170c2e87': { name: 'Holiday Beyond the Means' }, // FAMAS G2
  '6b2cf7fcc1c957ea840a1c79': { name: 'Illegal Logging' }, // G3 SEF
};
// One source only, and an older one (Tarkov Market, before update 1.4).
const CRAFT_MAYBE = { '655b675e1f2b6843ec751fd6': 'Antique Enthusiast' }; // Bagariy
// Quests whose barter tarkov.dev shows as open, with a second source saying it isn't (Tarkov Market: Jaeger's Zeus-Pro).
const BARTER_SURE = new Set(['Broadcast - Part 5']);
// The tree's crafts that are open once it's built (two guides, the same seven). Any other without a quest may need one.
const TREE = '5df8a81f8f77747fcf5f5702';
const TREE_OPEN = new Set(['6b2cfd0732de1c30c00678ee', '6b2cfe65d427f6d4fa063769', '6b2cfdfab00eb296170c2eba', '61b9d9deef9a1b5d6a798986', '6b2cfc61c1c957ea840a1c8c', '6b2cfc991946f800cc061c16', '693addffbf53dfaae20dfde9']);

const idOf = x => (typeof x === 'string' ? x : x?.id || null);
const list = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);

// tasks: tarkov.dev's raw quest list with names filled in. items: the app's items (their cash offers name their quest).
function linkTradeQuests({ crafts = [], barters = [], tasks = [], items = [], traders = [] }) {
  const quests = list(tasks?.tasks ?? tasks), byId = new Map(quests.map(q => [q.id, q])), byName = new Map(quests.map(q => [q.name, q]));
  const nameOf = new Map(items.map(i => [i.id, i.name])), traderName = new Map(traders.map(t => [t.id, t.name]));
  const same = (a, b) => a === b || (!!nameOf.get(a) && (nameOf.get(a) === `${nameOf.get(b)} Default` || nameOf.get(b) === `${nameOf.get(a)} Default`));
  const opens = []; // { q, start, craft: bool, at: station or trader id, level, item }
  for (const q of quests) for (const [start, r] of [[true, q.startRewards], [false, q.finishRewards]]) {
    for (const c of list(r?.craftUnlock)) opens.push({ q, start, craft: true, at: idOf(c.station), level: c.level, item: idOf(c.item ?? c.rewardItems?.[0]?.item) });
    for (const o of list(r?.offerUnlock)) opens.push({ q, start, craft: false, at: idOf(o.trader), level: o.level, item: idOf(o.item) });
  }
  const add = (t, q, start) => { const had = t.quests.find(x => x.id === q.id); if (had) had.start ||= start; else t.quests.push({ id: q.id, name: q.name, start }); };
  const fits = (o, t) => (t.kind === 'craft' ? o.craft && o.at === t.stationId && same(o.item, t.out.id) : !o.craft && o.at === t.traderId && o.level === t.level && o.item === t.out.id);

  for (const t of [...crafts, ...barters]) {
    t.quests = t.taskId ? [{ id: t.taskId, name: byId.get(t.taskId)?.name || t.taskName || null, start: opens.some(o => o.start && o.q.id === t.taskId && fits(o, t)) && !opens.some(o => !o.start && o.q.id === t.taskId && fits(o, t)) }] : [];
  }
  // A quest's rewards can name a trade that tarkov.dev put under another quest (the BEAR and the USEC one of a pair, or two
  // quests with one reward): then either opens it. One that tarkov.dev already tied to another trade of that item stays there.
  const cash = new Map(); // trader|level|item -> quests of cash offers ('' = open to all)
  const cashQuests = new Map(); // trader|item -> quests tied to its cash offers
  for (const i of items) for (const o of i.traderBuy || []) {
    const k = `${o.trader}|${o.level || 1}|${i.id}`;
    cash.set(k, [...(cash.get(k) || []), o.quest || '']);
    if (o.quest) cashQuests.set(`${o.trader}|${i.id}`, [...(cashQuests.get(`${o.trader}|${i.id}`) || []), o.quest]);
  }
  for (const o of opens) {
    const pool = (o.craft ? crafts : barters).filter(t => fits(o, t));
    if (!pool.length || pool.some(t => t.quests.some(x => x.id === o.q.id))) continue;
    if (o.craft) { for (const t of pool) if (pool.length === 1 || t.quests.length) add(t, o.q, o.start); continue; }
    const tr = traderName.get(o.at) || o.at;
    const elsewhere = barters.some(t => t.traderId === o.at && t.out.id === o.item && t.taskId === o.q.id) || (cashQuests.get(`${tr}|${o.item}`) || []).includes(o.q.id);
    if (elsewhere) continue;
    const locked = pool.filter(t => t.taskId), sold = cash.get(`${tr}|${o.level}|${o.item}`) || [];
    const open = pool.filter(t => !t.taskId && !t.quests.length);
    if (locked.length && open.length === 1) open[0].maybeQuest = { name: o.q.name, listed: true }; // two trades of it at that level, one without a quest: likely that one's
    else if (locked.length) { for (const t of locked) add(t, o.q, o.start); } else if (pool.length === 1 && !sold.length) { // the only trade it can mean
      if (BARTER_SURE.has(o.q.name)) add(pool[0], o.q, o.start); else pool[0].maybeQuest = { name: o.q.name, listed: true };
    }
  }
  for (const c of crafts) {
    if (c.quests.length) continue;
    const known = CRAFT_QUESTS[c.id];
    if (known) {
      const q = byName.get(known.name);
      if (q) c.quests.push({ id: q.id, name: q.name, start: false });
      else c.maybeQuest = { name: known.name, listed: false };
      if (known.note) c.questNote = known.note;
    } else if (CRAFT_MAYBE[c.id]) c.maybeQuest = { name: CRAFT_MAYBE[c.id], listed: true };
    else if (c.stationId === TREE && !TREE_OPEN.has(c.id)) c.maybeQuest = { name: null, listed: false };
  }
  return { crafts, barters };
}

// The quests a trade waits for: [] when it's open to this character. done: quests he has finished; taken: those and the ones he's on.
function questsMissing(t, done, taken = done) {
  const q = t.quests || (t.taskId ? [{ id: t.taskId, name: t.taskName || null, start: false }] : []);
  return !done || !q.length || q.some(x => (x.start ? taken || done : done).has(x.id)) ? [] : q;
}

module.exports = { linkTradeQuests, questsMissing, CRAFT_QUESTS };
