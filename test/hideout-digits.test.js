'use strict';
// The level numbers in the Hideout's bottom bar, read from a crop of a real 4K screenshot.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { readPng } = require('./helpers/png');
const { hideoutDigits } = require('../public/digits');
const { readHideoutWords } = require('../lib/hideout');

const img = readPng(path.join(__dirname, 'fixtures', 'hideout-bar-4k.png'));
// Name boxes as the text reader gave them on the full screenshot, moved up by the 1880 px cut off the top.
const Y = 1986 - 1880;
const names = [
  ['Heating', 169, 326, 36, 2], ['Intelligence', 577, 825, 36, 1], ['Shooting', 1239, 1421, 36, 1], ['Water', 1818, 1945, 29, 2],
  ['Cultist', 2408, 2547, 29, undefined], ['Generator', 2938, 3152, 29, null], ['Gym', 3403, 3485, 36, undefined], ['Tllum', 3738, 3838, 29, null],
];

test('reads "01" and "02" under the bar icons, and admits when a badge covers one', () => {
  const got = {};
  for (const [name, x0, x1, h] of names) {
    const cap = h * (/[gjpqy]/.test(name) ? 0.8 : 1);
    const r = hideoutDigits.readLevel(img, { x0, y0: Y, x1, y1: Y + h }, cap);
    got[name] = r.seen ? r.level : undefined;
  }
  assert.deepStrictEqual(got, Object.fromEntries(names.map(n => [n[0], n[4]])));
});

test('name matching gives the box and capital height, and takes "02" as level 2', () => {
  const stations = [{ id: 'h', name: 'Heating', levels: [1, 2, 3].map(level => ({ level, items: [] })) },
    { id: 'w', name: 'Water Collector', levels: [1, 2, 3].map(level => ({ level, items: [] })) }];
  const words = [
    { text: 'Heating', x0: 169, y0: 1986, x1: 326, y1: 2022 }, { text: '02', x0: 108, y0: 2040, x1: 150, y1: 2066 },
    { text: 'Water', x0: 1818, y0: 1986, x1: 1945, y1: 2015 }, { text: 'Collector', x0: 1967, y0: 1986, x1: 2157, y1: 2015 },
  ];
  const { stations: found } = readHideoutWords(words, stations);
  const heat = found.find(f => f.stationId === 'h'), water = found.find(f => f.stationId === 'w');
  assert.strictEqual(heat.level, 2);
  assert.strictEqual(heat.cap, 28.8);
  assert.deepStrictEqual(water.box, { x0: 1818, y0: 1986, x1: 2157, y1: 2015 });
  assert.strictEqual(water.cap, 29);
});
