'use strict';
// Prints the shape of tarkov.dev data the app may use next (ammo, crafts, barters, extracts, traders),
// so new features are built on the real field names. Run in CI; never fails the build.
const os = require('os');
const path = require('path');
const fs = require('fs');
const { TarkovDev } = require('../lib/tarkovdev');

const cut = (v, n = 900) => JSON.stringify(v)?.slice(0, n);
const keys = arr => { const k = {}; for (const x of arr) if (x && typeof x === 'object') for (const kk of Object.keys(x)) k[kk] = (k[kk] || 0) + 1; return JSON.stringify(k); };
const list = d => { const v = d?.data ?? d; return Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v).find(Array.isArray) || Object.values(v) : []; };

(async () => {
  const td = new TarkovDev({ cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-probe-')) });
  // The user, Dec 18: Interchange loot shows in the wrong store. Dump the mall's locks, containers and loose loot to check the drawn floors.
  try {
    const maps = (await td.getMaps('regular')).data;
    const ic = maps.find(x => x.normalizedName === 'interchange');
    const r = p => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.z * 10) / 10];
    console.log(`PROBE IC locks ${JSON.stringify(ic.locks.map(l => [l.keyName, ...r(l.position)]))}`);
    console.log(`PROBE IC loot ${JSON.stringify(ic.loot.map(l => [l.name, ...r(l.position)]))}`);
    console.log(`PROBE IC switches ${JSON.stringify(ic.switches.map(l => [l.name, ...r(l.position)]))}`);
    console.log(`PROBE IC loose ${JSON.stringify(ic.looseLoot.map(l => r(l.position)))}`);
  } catch (e) { console.log(`PROBE IC failed: ${e.message}`); }
  // The user, Dec 18: Labyrinth puzzle tips. Where tarkov.dev puts its locks, switches and the puzzle items' spawns.
  try {
    const maps = (await td.getMaps('regular')).data;
    const lab = maps.find(x => x.normalizedName === 'the-labyrinth');
    const raw = await td.getJsonSet('regular/items');
    const d = raw?.data ?? raw;
    const items = Array.isArray(d.items) ? d.items : Object.values(d.items || {});
    const en = await td.getJsonSet('regular/items_en').catch(() => null);
    const dict = en?.data ?? en ?? {};
    const nm = i => i.name || dict[`${i.id} Name`] || dict[i.name] || i.id;
    const want = new Map(items.filter(i => /labyrinth|key 0[1-4]|handwheel|blowtorch|gas torch|torch|BBO/i.test(`${nm(i)} ${i.shortName || dict[`${i.id} ShortName`] || ''}`)).map(i => [i.id, `${nm(i)} [${i.shortName || dict[`${i.id} ShortName`] || ''}]`]));
    console.log(`PROBE LAB items ${JSON.stringify([...want.entries()]).slice(0, 3000)}`);
    const r = p => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.z * 10) / 10];
    console.log(`PROBE LAB locks ${JSON.stringify(lab.locks.map(l => [l.keyName, l.keyId, l.type, ...r(l.position)]))}`);
    console.log(`PROBE LAB switches ${JSON.stringify(lab.switches.map(l => [l.name, l.type, ...r(l.position)]))}`);
    console.log(`PROBE LAB extracts ${JSON.stringify(lab.extracts.map(l => [l.name, ...r(l.position)]))}`);
    console.log(`PROBE LAB spots ${JSON.stringify(lab.looseLoot.filter(l => l.items.some(id => want.has(id))).map(l => [l.items.filter(id => want.has(id)).map(id => want.get(id)), ...r(l.position)]))}`);
    console.log(`PROBE LAB loot ${JSON.stringify(lab.loot.map(l => [l.name, ...r(l.position)])).slice(0, 4000)}`);
  } catch (e) { console.log(`PROBE LAB failed: ${e.message}`); }
  // The user, Dec 18: battle pass (TerraGroup) documents on the map. Does tarkov.dev know them and where they spawn?
  for (const m of ['regular', 'pve', 'pvp-season']) {
    try {
      const raw = await td.getJsonSet(`${m}/items`);
      const d = raw?.data ?? raw;
      const items = Array.isArray(d.items) ? d.items : Object.values(d.items || {});
      const docs = items.filter(i => /terragroup.*doc|documents?\b|battle ?pass|\bdocs?\b/i.test(`${i.name} ${i.shortName}`));
      if (m === 'regular') {
        const fresh = items.filter(i => /^6a[3-9]/.test(i.id)).sort((a, b) => a.id.localeCompare(b.id));
        console.log(`PROBE BP2 new items ${fresh.length}: ${fresh.slice(0, 80).map(i => `${i.name} [${i.shortName}] ${i.id} t=${(i.types || []).join('/')}`).join(' | ')}`);
        const mraw2 = await td.getJsonSet(`${m}/maps`);
        const maps2 = Object.values((mraw2?.data ?? mraw2).maps || {});
        const byId = new Map(items.map(i => [i.id, i]));
        const cnt = {};
        for (const mp of maps2) for (const x of mp.lootLoose || []) for (const it of x.items || []) { const id = typeof it === 'string' ? it : it?.id; if (/^6a[3-9]/.test(id || '')) { const k = `${byId.get(id)?.name || id}`; cnt[k] = cnt[k] || {}; cnt[k][mp.normalizedName] = (cnt[k][mp.normalizedName] || 0) + 1; } }
        console.log(`PROBE BP2 new items on maps ${JSON.stringify(cnt).slice(0, 4000)}`);
        const bp = items.filter(i => /battle ?pass|\(BP|blueprint|documentation|personnel|test results|technical|project/i.test(`${i.name} ${i.shortName}`));
        console.log(`PROBE BP2 named ${bp.length}: ${bp.slice(0, 60).map(i => `${i.name} [${i.shortName}] ${i.id}`).join(' | ')}`);
      }
      console.log(`PROBE BP ${m} items top keys ${Object.keys(d || {}).join(',')}; doc-like items ${docs.length}: ${docs.slice(0, 40).map(i => `${i.name} [${i.shortName}] ${i.id} types=${(i.types || []).join('/')}`).join(' | ')}`);
      const mraw = await td.getJsonSet(`${m}/maps`);
      const md = mraw?.data ?? mraw;
      console.log(`PROBE BP ${m} maps top keys ${Object.keys(md || {}).join(',')}`);
      const maps = Object.values(md.maps || {});
      const ids = new Set(docs.map(i => i.id));
      for (const mp of maps) {
        const loose = (mp.lootLoose || []).filter(x => (x.items || []).some(it => ids.has(typeof it === 'string' ? it : it?.id || it?.item)));
        const cont = (mp.lootContainers || []).filter(c => /doc|terra|pass/i.test(JSON.stringify(c.lootContainer || c).slice(0, 200)));
        if (loose.length || cont.length) console.log(`PROBE BP ${m} ${mp.normalizedName}: loose spots with docs ${loose.length} e.g. ${cut(loose[0], 300)}; doc containers ${cont.length} e.g. ${cut(cont[0], 200)}`);
      }
      const mk = {}; for (const mp of maps) for (const k of Object.keys(mp)) mk[k] = (mk[k] || 0) + 1;
      console.log(`PROBE BP ${m} map keys ${JSON.stringify(mk)}`);
    } catch (e) { console.log(`PROBE BP ${m} failed: ${e.message}`); }
  }
  // Quest rewards and trader requirements (quest chain view).
  for (const m of ['regular', 'pvp-season']) {
    try {
      const raw = await td.getJsonSet(`${m}/tasks`);
      const d = raw?.data ?? raw;
      const tasks = Object.values(d?.tasks || {}).filter(Boolean);
      console.log(`PROBE ${m}/tasks top keys: ${Object.keys(d || {}).join(',')}; task keys ${keys(tasks.slice(0, 200))}`);
      const fr = tasks.map(t => t.finishRewards).filter(Boolean);
      console.log(`PROBE finishRewards keys ${keys(fr)}; start ${keys(tasks.map(t => t.startRewards).filter(Boolean))}`);
      for (const k of ['items', 'traderStanding', 'offerUnlock', 'skillLevelReward', 'traderUnlock', 'craftUnlock', 'achievement', 'customization']) {
        const ex = fr.find(r => Array.isArray(r[k]) ? r[k].length : r[k]);
        console.log(`PROBE finishRewards.${k}: ${cut(ex?.[k], 500)}`);
      }
      const tr = tasks.find(t => (t.traderRequirements || []).length);
      console.log(`PROBE traderRequirements ${cut(tr?.traderRequirements, 400)}; traderLevelRequirements ${cut(tasks.find(t => (t.traderLevelRequirements || []).length)?.traderLevelRequirements, 300)}`);
      const th = tasks.filter(t => /therapist/i.test(String(t.trader)) || t.trader === '54cb57776803fa99248b456e');
      console.log(`PROBE therapist tasks ${th.length}; first ${cut({ name: th[0]?.name, exp: th[0]?.experience, req: th[0]?.taskRequirements, fr: th[0]?.finishRewards }, 900)}`);
      const items = await td.getJson(`https://json.tarkov.dev/${m}/items_en`).catch(() => null);
      console.log(`PROBE items_en sample keys ${Object.keys(items?.data ?? items ?? {}).slice(0, 5).join(' | ')}`);
    } catch (err) { console.log(`PROBE ${m}/tasks failed: ${err.message}`); }
  }
  for (const m of ['regular', 'pvp-season']) {
    for (const f of ['items']) {
      try {
        const raw = await td.getJsonSet(`${m}/${f}`);
        const d = raw?.data ?? raw;
        console.log(`PROBE ${m}/${f} top keys: ${Object.keys(d || {}).join(',')}`);
        if (f === 'items') {
          const items = Array.isArray(d.items) ? d.items : Object.values(d.items || {});
          const ammo = items.filter(i => (i.types || []).includes('ammo'));
          console.log(`PROBE items ${items.length}, ammo ${ammo.length}; item keys ${keys(items.slice(0, 50))}`);
          const ex = ammo.find(a => /M855A1|7N39|BS/.test(a.shortName || a.name)) || ammo[0];
          console.log(`PROBE ammo props ${cut(ex.properties, 1500)}`);
          console.log(`PROBE ammo calibers ${JSON.stringify([...new Set(ammo.map(a => a.properties?.caliber))])}`);
          console.log(`PROBE ammo types ${JSON.stringify(ammo.slice(0, 5).map(a => a.types))}; grenades etc ${ammo.filter(a => !a.properties?.penetrationPower).map(a => a.shortName).slice(0, 20).join(',')}`);
          for (const sn of ['M856A1', 'M855', 'PS gs', 'BS gs']) {
            const a = ammo.find(x => x.shortName === sn);
            console.log(`PROBE ammo buy ${sn}: buyFromTrader ${cut(a?.buyFromTrader, 600)} lastLow ${a?.lastLowPrice} avg ${a?.avg24hPrice} offers ${a?.lastOfferCount} types ${cut(a?.types)}`);
          }
          const plate = items.find(i => i.properties?.armorClass);
          console.log(`PROBE armorClass item ${plate?.name} ${cut(plate?.properties, 400)}`);
          const armor = items.find(i => (i.types || []).includes('armor'));
          console.log(`PROBE armor example ${cut(armor?.properties, 600)}`);
          const gun = items.find(i => (i.types || []).includes('gun'));
          console.log(`PROBE gun example props ${cut(gun?.properties, 500)}`);
        } else if (f === 'maps') {
          const maps = Object.values(d.maps || {});
          const cus = maps.find(x => x.normalizedName === 'customs') || maps[0];
          console.log(`PROBE map keys ${keys(maps)}; customs raidDuration ${cus?.raidDuration}`);
          console.log(`PROBE extract keys ${keys(maps.flatMap(x => x.extracts || []))}`);
          const ex = maps.flatMap(x => x.extracts || []);
          console.log(`PROBE extracts sample ${cut(ex.filter(e => e.transferItem || e.switches?.length || e.description).slice(0, 4), 1500)}`);
          console.log(`PROBE customs extracts ${cut((cus?.extracts || []).map(e => ({ ...e, position: undefined, outline: undefined })), 1500)}`);
        } else {
          const arr = list(d);
          console.log(`PROBE ${f} count ${arr.length}; keys ${keys(arr)}`);
          console.log(`PROBE ${f} example ${cut(arr[0], 1500)}`);
        }
      } catch (e) { console.log(`PROBE ${m}/${f} failed: ${e.message}`); }
    }
  }
})();
