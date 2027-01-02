'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { has } = require('../public/textfind');

// The user, Jan 1: searching "rat cola" showed nothing.
test('search: spaces, hyphens, dots and capitals do not have to match', () => {
  for (const [text, q] of [['Can of RatCola soda', 'rat cola'], ['Can of RatCola soda', 'RATCOLA'], ['Can of RatCola soda', 'rat-cola'], ['Kel-Tec RFB 7.62x51 rifle', 'keltec'], ['Kel-Tec RFB 7.62x51 rifle', 'kel tec rfb'],
    ['Kalashnikov AK-74N 5.45x39 assault rifle', 'ak74'], ['Kalashnikov AK-74N 5.45x39 assault rifle', 'ak 74n'], ['6B23-1 body armor', '6b23 1'], ['7.62x39mm PS gzh', '762x39'], ["Skier's wallet", 'skiers wallet'], ['Can of RatCola soda', 'cola'], ['anything', '  ']]) assert.ok(has(text, q), `${q} finds ${text}`);
});

test('search: no matches across words that were not asked for', () => {
  for (const [text, q] of [['Can of TarCola soda', 'rat cola'], ['M Reshala', 'mre'], ['Black hose', 'khose'], ['Simple wallet', '-'], ['', 'rat']]) assert.ok(!has(text, q), `${q} leaves ${text}`);
});
