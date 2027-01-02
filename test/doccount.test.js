'use strict';
// The document counter: by type, one 24 hour count for every mode, limits that can be changed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DocCount, DAY } = require('../lib/doccount');
const { SEASONS } = require('../lib/bpdocs');
const { Progress } = require('../lib/progress');
const { Settings } = require('../lib/settings');
const { createApp } = require('../server');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-doc-'));
const S = 'pvp-season', T = 1.8e12;

test('counts by type, kept on disk; the 24 hours run from the first one, then the day\'s count starts over', () => {
  const dir = tmp(), c = new DocCount(dir);
  assert.deepEqual(c.view(S, T), { today: {}, all: {}, count: 0, limit: 25, limitSet: false, guideLimit: 25, endsAt: null });
  c.add('a', 1, T); c.add('a', 1, T + 5000); c.add('b', 1, T + DAY - 1);
  const v = new DocCount(dir).view('pve', T + DAY - 1);
  assert.deepEqual([v.today, v.count, v.endsAt, v.limit], [{ a: 2, b: 1 }, 3, T + DAY, 10]);
  const next = c.view(S, T + DAY);
  assert.deepEqual([next.today, next.count, next.endsAt, next.all], [{}, 0, null, { a: 2, b: 1 }]);
  c.add('b', 1, T + 2 * DAY);
  assert.equal(c.view(S, T + 2 * DAY).endsAt, T + 3 * DAY);
});

test('a wrong tap comes off, never below what was tapped today; starting the day over keeps the total', () => {
  const c = new DocCount(tmp());
  c.add('a', 1, T); c.add('a', -1, T);
  assert.deepEqual([c.view(S, T).endsAt, c.view(S, T).all], [null, {}], 'the only tap was a mistake: no day has begun');
  c.add('a', 1, T);
  assert.equal(c.view(S, T + DAY).count, 0);
  c.add('a', -1, T + DAY);
  assert.deepEqual(c.view(S, T + DAY).all, { a: 1 }, 'yesterday\'s stay');
  c.add('b', 1, T + DAY); c.newDay();
  assert.deepEqual([c.view(S, T + DAY).count, c.view(S, T + DAY).all], [0, { a: 1, b: 1 }]);
});

test('limits can be set per mode and go back to the guide\'s number', () => {
  const dir = tmp(), c = new DocCount(dir);
  c.setLimit(S, 30);
  const v = new DocCount(dir).view(S, T);
  assert.deepEqual([v.limit, v.limitSet, v.guideLimit], [30, true, 25]);
  assert.equal(c.view('regular', T).limit, 10);
  c.setLimit(S, null);
  assert.equal(c.view(S, T).limit, 25);
  assert.throws(() => c.setLimit('arena', 5));
});

test('the page\'s data: the newest season\'s types, one count for all modes, bad requests refused', async t => {
  const dir = tmp(), names = ['PMC personnel files', 'Financial documents'];
  const items = [...names.map((n, i) => ({ id: SEASONS[0].ids[i], name: n, icon: `old${i}` })), ...names.map((n, i) => ({ id: SEASONS[1].ids[i], name: `${n} (Season 2)`, icon: `pic${i}` })), { id: '6a3183258f113efdb7093622', name: 'Classified documents' }, { id: 'x', name: 'Rifle' }];
  const td = { getItems: async () => ({ data: { items } }), getSeason: async () => null };
  const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/api/documents`;
  const get = async m => (await fetch(`${url}?mode=${m}`)).json();
  const post = async b => (await fetch(url, { method: 'POST', body: JSON.stringify(b) })).status;
  const fin = SEASONS[1].ids[1];
  assert.deepEqual((await get(S)).types, [{ id: fin, name: 'Financial documents', icon: 'pic1', oldIcon: 'old1' }, { id: SEASONS[1].ids[0], name: 'PMC personnel files', icon: 'pic0', oldIcon: 'old0' }]);
  assert.deepEqual([await post({ id: fin, step: 1, mode: S }), await post({ id: fin, step: 1, mode: 'pve' })], [200, 200]);
  assert.equal((await get('regular')).count, 2);
  assert.deepEqual([await post({ id: '__proto__', step: 1 }), await post({ id: fin, step: 9 }), await post({}), await post({ limit: 3, mode: 'arena' })], [400, 400, 400, 400]);
  assert.equal(await post({ limit: 30, mode: S }), 200);
  assert.deepEqual([(await get(S)).limit, (await get('pve')).limit], [30, 10]);
  assert.equal(await post({ newDay: true }), 200);
  const v = await get(S);
  assert.deepEqual([v.count, v.all[fin], v.season], [0, 2, 2]);
  assert.deepEqual(v.pass, { documents: 499, rewards: 50, pages: 11 }, 'what season 2\'s whole pass takes');
});
