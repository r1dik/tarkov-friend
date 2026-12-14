// Lab only: print the shape of tarkov.dev's map data (mobs, locks, switches, loot, spawns, floors).
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); };
const short = (v, n = 1200) => String(JSON.stringify(v)).slice(0, n);
(async () => {
  const raw = await get('https://json.tarkov.dev/regular/maps');
  const en = await get('https://json.tarkov.dev/regular/maps_en');
  const d = raw.data;
  const mobs = d.mobs; console.log('mobs type', Array.isArray(mobs) ? 'array' : typeof mobs, 'n', Object.keys(mobs).length);
  console.log('mob sample', short(Object.entries(mobs).slice(0, 3)));
  console.log('lootContainers sample', short(Object.entries(d.lootContainers).slice(0, 4)));
  console.log('translations sample', short(raw.translations, 300));
  const enKeys = Object.keys(en.data); console.log('en keys sample', short(enKeys.filter(k => !/^[0-9a-f]{24} /.test(k)).slice(0, 40)));
  const sh = Object.values(d.maps).find(x => x.normalizedName === 'shoreline');
  const cu = Object.values(d.maps).find(x => x.normalizedName === 'customs');
  console.log('locks', sh.locks.length, short(sh.locks.slice(0, 3)));
  console.log('switches', cu.switches.length, short(cu.switches.slice(0, 3), 2000));
  console.log('map lootContainers', sh.lootContainers.length, short(sh.lootContainers.slice(0, 3)));
  console.log('container kinds', short([...new Set(sh.lootContainers.map(c => c.lootContainer || c.id))].map(id => [id, d.lootContainers[id]?.name || en.data[`${id} Name`]])));
  console.log('hazards', short(sh.hazards?.slice(0, 2)));
  console.log('lootLoose', short(sh.lootLoose?.slice?.(0, 2)));
  const cats = {}; for (const s of sh.spawns) { const k = `${s.sides}|${s.categories}`; cats[k] = (cats[k] || 0) + 1; } console.log('spawn kinds', short(cats));
  console.log('extracts sample', short(sh.extracts.slice(0, 1)));
  const meta = await get('https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json');
  for (const g of meta) for (const m of g.maps.filter(y => y.projection === 'interactive')) console.log('meta', m.key, 'svg', !!m.svgPath, 'tile', !!m.tilePath, 'heightRange', short(m.heightRange), 'layers', short((m.layers || []).map(l => ({ n: l.name, s: l.svgLayer, t: l.tilePath ? 'tile' : '', show: l.show, e: l.extents })), 900));
})().catch(e => { console.log('ERR', e.stack); });
