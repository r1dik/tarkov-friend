'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { rowsThatFit } = require('../public/raidinfo');

test('the raid information in the corner: as many extracts as fit, with a line for the rest', () => {
  assert.equal(rowsThatFit(6, 80, 19, 450), 6);
  assert.equal(rowsThatFit(6, 80, 19, 194), 6);
  assert.equal(rowsThatFit(6, 80, 19, 193), 4); // one row's height goes to "2 more"
  assert.equal(rowsThatFit(6, 80, 19, 90), 0);
  assert.equal(rowsThatFit(6, 80, 19, -40), 0);
  assert.equal(rowsThatFit(0, 45, 19, 40), 0);
});
