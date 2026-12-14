// Lab only: print the shape of tarkov.dev's map data (bosses, spawns, floors).
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); };
const short = (v, n = 1500) => JSON.stringify(v).slice(0, n);
(async () => {
  for (const m of ['regular', 'pve', 'pvp-season']) {
    try {
      const raw = await get(`https://json.tarkov.dev/${m}/maps`);
      const maps = Object.values(raw.data?.maps || raw.maps || {});
      console.log(`== ${m}: top keys ${Object.keys(raw)} data keys ${Object.keys(raw.data || {})}, ${maps.length} maps`);
      const sh = maps.find(x => /shoreline/i.test(x.normalizedName || x.name || '')) || maps[0];
      console.log('map keys', Object.keys(sh));
      console.log('bosses[0]', short(sh.bosses?.[0]));
      console.log('bosses count by map', maps.map(x => `${x.normalizedName || x.name}:${(x.bosses || []).length}/${(x.spawns || []).length}`).join(' '));
      console.log('spawns sample', short((sh.spawns || []).filter(s => (s.categories || []).includes('boss')).slice(0, 4)));
      if (m === 'regular') {
        const en = await get(`https://json.tarkov.dev/${m}/maps_en`).catch(e => ({ err: e.message }));
        console.log('maps_en keys', Object.keys(en), short(en, 800));
      }
    } catch (e) { console.log(m, 'ERR', e.message); }
  }
  try {
    const g = await fetch('https://api.tarkov.dev/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ maps(lang: en) { normalizedName bosses { boss { name normalizedName imagePortraitLink } spawnChance spawnLocations { spawnKey name chance } } spawns { zoneName position { x y z } sides categories } } }' }) });
    const j = await g.json();
    const sh = (j.data?.maps || []).find(x => x.normalizedName === 'shoreline');
    console.log('GQL', g.status, short(sh?.bosses?.[0]), short(sh?.spawns?.filter(s => s.categories?.includes('boss')).slice(0, 3)), short(j.errors, 300));
  } catch (e) { console.log('GQL ERR', e.message); }
  const meta = await get('https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json');
  const shm = meta.find(x => x.normalizedName === 'shoreline');
  console.log('meta shoreline', short(shm, 300));
  for (const map of shm.maps) console.log('meta map', map.key, map.projection, 'layers:', short(map.layers, 2500), 'heightRange', short(map.heightRange));
  console.log('maps with layers', meta.flatMap(x => x.maps.filter(y => y.layers?.length).map(y => `${y.key}:${y.layers.length}`)).join(' '));
})();
