'use strict';
// Diagnostic: prints the shape of tarkov.dev's prebuilt JSON files.
const B = 'https://json.tarkov.dev/';
const get = async p => { const r = await fetch(B + p); if (!r.ok) throw new Error(`${p} ${r.status}`); return r.json(); };
const cut = (o, n = 1500) => JSON.stringify(o).slice(0, n);
(async () => {
  for (const p of ['regular/tasks', 'regular/maps', 'regular/traders', 'pvp-season/tasks', 'pvp-season/maps', 'pvp-season/season', 'status']) {
    try {
      const j = await get(p);
      console.log(`== ${p}: top ${Object.keys(j)} | data keys ${j.data && Object.keys(j.data)} | translations ${cut(j.translations, 600)}`);
      if (p.endsWith('tasks')) {
        const tasks = Object.values(j.data.tasks);
        console.log(`tasks: ${tasks.length}`);
        const t = tasks.find(x => x.objectives?.some(o => o.zones?.length)) || tasks[0];
        console.log(`task: ${cut(t, 2500)}`);
        const q = tasks.flatMap(x => x.objectives).find(o => o.questItem);
        console.log(`questItem obj: ${cut(q, 800)}`);
        console.log(`questItems sample: ${cut(Object.values(j.data.questItems || {})[0], 400)}`);
      }
      if (p.endsWith('maps')) {
        const ms = Object.values(j.data.maps);
        const m = ms.find(x => x.normalizedName === 'customs') || ms[0];
        console.log(`maps: ${ms.length}; map keys ${Object.keys(m)}`);
        console.log(`map scalar: ${cut(Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v !== 'object')), 600)}`);
        console.log(`extract: ${cut(m.extracts?.[0], 400)}`);
        console.log(`transit: ${cut(m.transits?.[0], 400)}`);
      }
      if (p.endsWith('traders')) console.log(`trader: ${cut(Object.values(j.data.traders || j.data)[0], 500)}`);
      if (p === 'pvp-season/season' || p === 'status') console.log(cut(j, 800));
    } catch (e) { console.log(`== ${p}: ${e.message}`); }
  }
  try { const en = await get('regular/tasks_en'); console.log(`tasks_en sample: ${cut(Object.entries(en.data).slice(0, 6), 600)}`); } catch (e) { console.log(`tasks_en: ${e.message}`); }
  try { const en = await get('regular/maps_en'); console.log(`maps_en sample: ${cut(Object.entries(en.data).slice(0, 6), 600)}`); } catch (e) { console.log(`maps_en: ${e.message}`); }
})();
