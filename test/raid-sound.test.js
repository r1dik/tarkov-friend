'use strict';
// The user, Dec 26: "turn off the loud beep for taking the starter screenshot".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Settings } = require('../lib/settings');

test('the raid start sound is off, also where it was saved as on; turning it on again sticks', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-snd-'));
  assert.equal(new Settings(path.join(dir, 'new')).get('shotReminderSound'), false);
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ shotReminder: true, shotReminderSound: true, autoUpdate: true, profiles: { 'pvp-season': { playerLevel: 7 } } }));
  const s = new Settings(dir);
  assert.equal(s.get('shotReminderSound'), false);
  assert.equal(s.get('shotReminder'), true);
  assert.equal(s.get('autoUpdate'), true);
  assert.equal(s.profile('pvp-season').playerLevel, 7);
  assert.equal(new Settings(dir).get('shotReminderSound'), false);
  s.update({ shotReminderSound: true });
  assert.equal(new Settings(dir).get('shotReminderSound'), true);
});
