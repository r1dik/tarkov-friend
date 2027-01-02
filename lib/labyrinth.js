'use strict';
// Labyrinth's five trap chambers (the user, Dec 18): how to get through each one, and where tarkov.dev's open
// map data puts the things they need: Key 01 to 04, the gas torch, the valve handwheel, the key doors and the
// trap switches. Steps are written for this app; a community guide was used only to check the facts.
const ITEMS = {
  '679baa2c61f588ae2b062a24': { kind: 'key', chamber: 1, label: 'Key 01' },
  '679baa4f59b8961f370dd683': { kind: 'key', chamber: 2, label: 'Key 02' },
  '679baa5a59b8961f370dd685': { kind: 'key', chamber: 3, label: 'Key 03' },
  '679baa9091966fe40408f149': { kind: 'key', chamber: 4, label: 'Key 04' },
  '678fa929819ddc4c350c0317': { kind: 'wheel', label: 'Valve handwheel' },
  '67ab3d4b83869afd170fdd3f': { kind: 'torch', label: 'Gas torch' },
};
// Later wipes may give these items new ids; their names still find them.
const BY_NAME = [
  [/^key 0([1-4])$/i, m => ({ kind: 'key', chamber: Number(m[1]), label: `Key 0${m[1]}` })],
  [/handwheel/i, () => ({ kind: 'wheel', label: 'Valve handwheel' })],
  [/gas torch|BBQ-S43/i, () => ({ kind: 'torch', label: 'Gas torch' })],
];

const CHAMBERS = [
  { n: 1, name: 'Toxic pool', steps: [
    'Key 01 lies somewhere in the rooms around this chamber.',
    'Unlock the chamber\'s door with Key 01.',
    'Press the button on the wall inside to drain the toxic pool.'] },
  { n: 2, name: 'Steam', steps: [
    'Key 02 lies in the rooms by this chamber.',
    'Unlock the door with Key 02.',
    'Pick up the valve handwheel. It only spawns upstairs, above this chamber.',
    'Fit the handwheel on the pipe valve near the start of the chamber and turn it to stop the steam.'] },
  { n: 3, name: 'Fire', steps: [
    'Key 03 lies in the rooms by this chamber.',
    'Unlock the door with Key 03.',
    'Bring a gas torch and cut open the sealed door by the chamber\'s start.',
    'Press the button on the electrical cabinet in that room to put the fire out.'] },
  { n: 4, name: 'Shotgun trap', steps: [
    'Key 04 lies in the corridor and rooms by this chamber.',
    'Unlock the door with Key 04.',
    'Crawl through into the next room and pull the lever to turn the shotguns off.',
    'Kick the door open to get back through.'] },
  { n: 5, name: 'Toxic puddle', steps: [
    'No key here: bring a gas torch.',
    'Cut open the big metal door with the torch.',
    'Pull the lever inside to raise the bridge over the toxic puddle.'] },
];

// Which chamber a trap switch or sealed door belongs to, from its name or, failing that, the nearest chamber.
const SWITCH_CHAMBER = [[/toxic pool/i, 1], [/steam/i, 2], [/fire/i, 3], [/shotgun/i, 4], [/toxic puddle/i, 5]];
const SWITCH_TIP = {
  1: 'Press to drain the toxic pool.',
  2: 'Fit the valve handwheel here and turn it to stop the steam.',
  3: 'Press to put the fire out.',
  4: 'Pull to turn the shotguns off.',
  5: 'Pull to raise the bridge over the toxic puddle.',
};

function itemInfo(id, items) {
  if (ITEMS[id]) return ITEMS[id];
  const it = items?.get?.(id);
  for (const [re, make] of BY_NAME) { const m = re.exec(it?.name || it?.shortName || ''); if (m) return make(m); }
  return null;
}

// What one of them is for, in words, or null for any other item. The chambers' key doors are in the map's locks already.
function puzzleItem(it) {
  const kind = itemInfo(it?.id, new Map([[it?.id, it]]))?.kind;
  return { wheel: 'Fits on the pipe valve in chamber 2 and stops the steam', torch: 'Cuts open the sealed doors of chambers 3 and 5' }[kind] || null;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// spots: [{ kind: key|wheel|torch|door|switch|sealed, chamber, label, tip, position, upstairs }]
function puzzleSpots(map, itemList = []) {
  const items = new Map((Array.isArray(itemList) ? itemList : Object.values(itemList || {})).map(i => [i.id, i]));
  const spots = [];
  const doors = [];
  for (const l of map?.locks || []) {
    const info = itemInfo(l.keyId, items);
    if (info?.kind !== 'key') continue;
    const d = { kind: 'door', chamber: info.chamber, label: `Chamber ${info.chamber} door`, tip: `Opens with ${info.label}.`, position: l.position };
    doors.push(d); spots.push(d);
  }
  const near = p => doors.reduce((b, d) => (!b || dist(d.position, p) < dist(b.position, p) ? d : b), null)?.chamber || null;
  for (const s of map?.switches || []) {
    const name = s.name || '';
    if (/trap switch/i.test(name)) {
      const c = (SWITCH_CHAMBER.find(([re]) => re.test(name)) || [])[1] || near(s.position);
      spots.push({ kind: 'switch', chamber: c, label: c ? `Chamber ${c} switch` : name, tip: SWITCH_TIP[c] || name, position: s.position });
    } else if (/sealed door/i.test(name)) {
      spots.push({ kind: 'sealed', chamber: null, label: 'Sealed door', tip: 'Cut it open with a gas torch.', position: s.position });
    }
  }
  // Sealed doors take the chamber of the nearest trap switch (Fire and Toxic puddle are the ones with one).
  const sw = spots.filter(x => x.kind === 'switch');
  for (const s of spots.filter(x => x.kind === 'sealed')) {
    const b = sw.reduce((m, x) => (!m || dist(x.position, s.position) < dist(m.position, s.position) ? x : m), null);
    if (b) s.chamber = b.chamber;
  }
  const floorY = (map?.extracts || []).map(e => e.position?.y).filter(Number.isFinite);
  const ground = floorY.length ? Math.max(...floorY) : 1.5;
  for (const s of map?.looseLoot || []) {
    const seen = new Set();
    for (const id of s.items) {
      const info = itemInfo(id, items);
      if (!info || seen.has(info.label)) continue;
      seen.add(info.label);
      const upstairs = s.position.y > ground + 2.2;
      spots.push({ ...info, chamber: info.chamber ?? null, tip: info.kind === 'key' ? `Can spawn here. Opens chamber ${info.chamber}.` : info.kind === 'wheel' ? 'Can spawn here. Needed in chamber 2.' : 'Can spawn here. Needed in chambers 3 and 5.', position: s.position, upstairs });
    }
  }
  return { chambers: CHAMBERS, spots };
}

module.exports = { CHAMBERS, puzzleSpots, puzzleItem };
