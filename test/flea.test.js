'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { fleaFee, analyzeItem, searchItems } = require('../lib/flea');
const { normalizeGraphqlItems, applyTranslations, normalizeSeasonItems } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');

const data = normalizeGraphqlItems({ items: fx.items, fleaMarket: fx.fleaMarket });
const byShort = s => data.items.find(i => i.shortName === s);

test('flea fee matches the standard formula', () => {
  assert.strictEqual(fleaFee(10000, 20000, { Ti: 0.03, Tr: 0.03 }), 1075); // 1074.2, rounded up
  // Intelligence Center 3 cuts the fee by 30%.
  assert.ok(fleaFee(10000, 20000, { Ti: 0.03, Tr: 0.03, intelCenter: 3 }) < 1075 * 0.71);
});

test('LEDX: flea wins over Therapist after the fee', () => {
  const a = analyzeItem(byShort('LEDX'), data.flea, { playerLevel: 20 });
  assert.strictEqual(a.verdict.sellTo, 'flea');
  assert.strictEqual(a.bestTrader.trader, 'Therapist');
  assert.ok(a.fee > 0 && a.fleaNet === 899999 - a.fee);
});

test('Bitcoin: Therapist beats the flea', () => {
  const a = analyzeItem(byShort('0.2BTC'), data.flea, { playerLevel: 20 });
  assert.strictEqual(a.verdict.sellTo, 'trader');
  assert.strictEqual(a.verdict.trader, 'Therapist');
});

test('no-flea item goes to the best trader', () => {
  const a = analyzeItem(byShort('SICC'), data.flea, { playerLevel: 20 });
  assert.strictEqual(a.verdict.sellTo, 'trader');
  assert.strictEqual(a.verdict.trader, 'Therapist');
  assert.strictEqual(a.perSlot, 108000);
  assert.strictEqual(a.cheapestBuy.trader, 'Peacekeeper');
});

test('below level 15 the trader wins for now, with a note about the flea', () => {
  const a = analyzeItem(byShort('LEDX'), data.flea, { playerLevel: 5 });
  assert.strictEqual(a.verdict.sellTo, 'trader');
  assert.strictEqual(a.verdict.trader, 'Therapist');
  assert.strictEqual(a.verdict.fleaLater, true);
  assert.match(a.verdict.reason, /level 15/);
});

test('search finds by short name and name', () => {
  assert.strictEqual(searchItems(data.items, 'ledx')[0].shortName, 'LEDX');
  assert.strictEqual(searchItems(data.items, 'bitcoin')[0].shortName, '0.2BTC');
  assert.strictEqual(searchItems(data.items, 'led-x')[0].shortName, 'LEDX');
  assert.strictEqual(searchItems(data.items, 'x').length, 0);
});

test('season data: translation keys are replaced and traders named', () => {
  const raw = {
    data: {
      items: { a: { id: 'a', name: 'k_name_a', shortName: 'k_short_a', basePrice: 100, width: 1, height: 1, types: [], lastLowPrice: 500,
        sellToTrader: [{ trader: 't1', price: 50, currency: 'RUB', priceRUB: 50 }], buyFromTrader: [] } },
      fleaMarket: { minPlayerLevel: 20, enabled: true, sellOfferFeeRate: 0.05, sellRequirementFeeRate: 0.05 },
    },
    translations: ['$.items.*.name', "$.items[*]['shortName']"],
  };
  const items = applyTranslations(raw, { data: { k_name_a: 'Alpha thing', k_short_a: 'Alpha' } });
  const rooted = applyTranslations({ data: { items: { a: { name: 'k_a', shortName: 'k_as' } } }, translations: ['$.data.items.*.name', '$.data.items.*.shortName'] }, { data: { k_a: 'LEDX Skin Transilluminator', k_as: 'LEDX' } });
  assert.equal(rooted.items.a.name, 'LEDX Skin Transilluminator');
  assert.equal(rooted.items.a.shortName, 'LEDX');
  const traders = applyTranslations({ data: { t1: { id: 't1', name: 'k_t1' } }, translations: ['$.*.name'] }, { data: { k_t1: 'Prapor' } });
  const n = normalizeSeasonItems(items, traders);
  assert.strictEqual(n.items[0].name, 'Alpha thing');
  assert.strictEqual(n.items[0].shortName, 'Alpha');
  assert.strictEqual(n.items[0].traderSell[0].trader, 'Prapor');
  assert.strictEqual(n.flea.minPlayerLevel, 20);
  assert.strictEqual(n.flea.Ti, 0.05);
});
