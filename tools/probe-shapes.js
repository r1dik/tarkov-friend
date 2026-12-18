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
