'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ammoFromProps, ammoTable, caliberName, classRatings } = require('../lib/ammo');
const { normalizeSeasonItems } = require('../lib/tarkovdev');

test('ammo: properties, caliber names and the armor class guide', () => {
  assert.strictEqual(caliberName('Caliber556x45NATO'), '5.56x45 NATO');
  assert.strictEqual(caliberName('Caliber545x39'), '5.45x39');
  assert.strictEqual(caliberName('Caliber999x12'), '9.99x12'); // unknown ones tidied up
  assert.strictEqual(ammoFromProps({ propertiesType: 'ItemPropertiesGrenade', caliber: 'x' }), null);
  assert.strictEqual(ammoFromProps({ propertiesType: 'ItemPropertiesAmmo', caliber: 'Caliber26x75', damage: 0, penetrationPower: 0 }), null); // a flare
  const a = ammoFromProps({ propertiesType: 'ItemPropertiesAmmo', caliber: 'Caliber12g', damage: 37, projectileCount: 8, penetrationPower: 2, armorDamage: 26, fragmentationChance: 0, initialSpeed: 410 });
  assert.strictEqual(a.projectiles, 8);
  assert.deepStrictEqual(classRatings(44), ['good', 'good', 'good', 'good', 'some', 'poor']);
});

test('ammo: the prebuilt item file keeps ammo stats, and the chart prices each round', () => {
  const data = normalizeSeasonItems({
    items: [
      { id: 'a', name: '5.45x39mm BS gs', shortName: 'BS', basePrice: 900, types: ['ammo', 'noFlea'], buyFromTrader: [{ trader: 'p', priceRUB: 1500, minTraderLevel: 4 }],
        properties: { propertiesType: 'ItemPropertiesAmmo', caliber: 'Caliber545x39', damage: 45, penetrationPower: 54, armorDamage: 63, fragmentationChance: 0.17, initialSpeed: 830 } },
      { id: 'b', name: '5.45x39mm PS gs', shortName: 'PS', basePrice: 100, types: ['ammo'], lastLowPrice: 150, buyFromTrader: [{ trader: 'p', priceRUB: 120, minTraderLevel: 1 }],
        properties: { propertiesType: 'ItemPropertiesAmmo', caliber: 'Caliber545x39', damage: 50, penetrationPower: 28, armorDamage: 34, fragmentationChance: 0.4, initialSpeed: 890 } },
      { id: 'c', name: 'Bandage', shortName: 'Bandage', basePrice: 100, types: ['meds'], properties: { propertiesType: 'ItemPropertiesMedicalItem' } },
    ],
    fleaMarket: { minPlayerLevel: 15 },
  }, { traders: { p: { name: 'Prapor' } } });
  assert.strictEqual(data.items[0].ammo.pen, 54);
  assert.strictEqual(data.items[2].ammo, undefined);
  const t = ammoTable(data.items, data.flea, { playerLevel: 20 });
  assert.deepStrictEqual(t.calibers, [{ id: 'Caliber545x39', name: '5.45x39', count: 2 }]);
  const bs = t.rows.find(r => r.id === 'a'), ps = t.rows.find(r => r.id === 'b');
  assert.strictEqual(bs.buy, null); // no flea for BS, and Prapor 4 is out of reach at level 1
  assert.deepStrictEqual(bs.later, { price: 1500, where: 'Prapor', level: 4 });
  assert.deepStrictEqual(ammoTable(data.items, data.flea, { playerLevel: 20 }, { Prapor: 4 }).rows.find(r => r.id === 'a').buy, { price: 1500, where: 'Prapor', level: 4 });
  assert.strictEqual(bs.beats, 5);
  assert.deepStrictEqual(ps.buy, { price: 120, where: 'Prapor', level: 1 }); // cheaper than the flea
  // Before the flea opens, only traders count.
  const low = ammoTable(data.items, data.flea, { playerLevel: 5 });
  assert.strictEqual(low.rows.find(r => r.id === 'b').fleaLocked, true);
});

test('ammo: /api/ammo lists rounds by caliber without grenades', async t => {
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const fx = require('./fixtures/graphql');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-ammo-'));
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: path.join(root, 'none'), screenshotsPath: path.join(root, 'none2') });
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
  const server = createApp({ settings, progress: new Progress(settings.dir), td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const r = await (await fetch(`http://127.0.0.1:${server.address().port}/api/ammo?mode=regular`)).json();
  assert.deepStrictEqual(r.calibers.map(c => c.name), ['5.56x45 NATO']);
  assert.deepStrictEqual(r.rows.map(x => x.shortName).sort(), ['FMJ', 'M855A1']);
  assert.strictEqual(r.rows.find(x => x.shortName === 'M855A1').beats, 4);
});

test('ammo: season trader offers at 1 rouble take the regular PvP price', () => {
  const { fillTraderPrices } = require('../lib/tarkovdev');
  const season = [{ id: 'a', traderBuy: [{ trader: 'Peacekeeper', priceRUB: 1, price: 0, currency: 'USD', level: 4 }], traderSell: [{ trader: 'Prapor', priceRUB: 0 }] },
    { id: 'b', traderBuy: [{ trader: 'Prapor', priceRUB: 120 }], traderSell: [] }];
  const regular = [{ id: 'a', traderBuy: [{ trader: 'Peacekeeper', priceRUB: 1038, price: 6, currency: 'USD', level: 4 }], traderSell: [] }];
  const out = fillTraderPrices(season, regular);
  assert.deepStrictEqual(out[0].traderBuy, [{ trader: 'Peacekeeper', priceRUB: 1038, price: 6, currency: 'USD', level: 4 }]);
  assert.deepStrictEqual(out[0].traderSell, []); // no match: dropped, not shown as free
  assert.strictEqual(out[1], season[1]);
});
