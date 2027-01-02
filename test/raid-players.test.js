'use strict';
// How many players a map's raid holds, under Raid in the map's side panel (the user, Dec 29 2026).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { playersRange, raidPlayers } = require('../public/raidplayers');
const map = (normalizedName, players) => ({ normalizedName, players });

test('tarkov.dev\'s ranges in words, and nothing for anything else', () => {
  assert.equal(playersRange('10-12'), '10 to 12');
  assert.equal(playersRange('1-5'), '1 to 5');
  assert.equal(playersRange('5-5'), 'up to 5');
  assert.equal(playersRange('8'), 'up to 8');
  for (const x of [null, undefined, '', '0-0', '12-10', 'many']) assert.equal(playersRange(x), null);
});

test('PvP and the season: PMCs, and the tooltip says player Scavs aren\'t counted', () => {
  for (const mode of ['regular', 'pvp-season']) {
    const r = raidPlayers([map('customs', '10-12')], mode);
    assert.equal(r.text, 'Player PMCs: 10 to 12');
    assert.match(r.title, /Player Scavs .* aren't counted/);
  }
});

test('night Factory has its own number, Labs Dark only when it differs', () => {
  assert.equal(raidPlayers([map('factory', '7-8'), map('night-factory', '5-6')], 'regular', ['day', 'night']).text, 'Player PMCs: 7 to 8 (day), 5 to 6 (night)');
  assert.equal(raidPlayers([map('the-lab', '8-10'), map('the-lab-dark', '8-10')], 'regular', ['regular', 'Labs Dark']).text, 'Player PMCs: 8 to 10');
  assert.equal(raidPlayers([map('factory', '7-8'), map('night-factory', null)], 'regular', ['day', 'night']).text, 'Player PMCs: 7 to 8');
});

test('Icebreaker and PvE: only your own group', () => {
  assert.equal(raidPlayers([map('icebreaker', '1-3')], 'pvp-season').text, 'Players: 1 to 3, only your own group');
  assert.equal(raidPlayers([map('customs', '10-12')], 'pve').text, 'No other players here in PvE, only your own group');
});

test('no number, no line', () => {
  assert.equal(raidPlayers([map('customs', null)], 'regular'), null);
  assert.equal(raidPlayers([], 'pve'), null);
});

test('the box in the corner of the map shows it, the side panel no longer does', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  assert.match(read('raidinfo.js'), /class="raid-players"/);
  assert.doesNotMatch(read('app.js'), /raid-players|Raids here last/);
});
