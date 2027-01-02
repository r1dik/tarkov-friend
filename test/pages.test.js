'use strict';
// When the app ends with its window, and when it must not. The clock is made up; Windows' answer too.
const test = require('node:test');
const assert = require('node:assert');
const { PageTracker } = require('../lib/pages');

const PC = { local: true, app: true }, TAB = { local: true, app: false }, PHONE = { local: false, app: false };
function setup({ raid = false, open = null } = {}) {
  const s = { t: 1e6, raid, open, asked: 0, quits: 0 };
  s.pages = new PageTracker({ inRaid: () => s.raid, now: () => s.t, log: {}, quit: () => { s.quits++; }, windowOpen: async () => { s.asked++; return typeof s.open === 'function' ? s.open() : s.open; } });
  s.run = async secs => { for (let i = 0; i < secs; i++) { s.t += 1000; await s.pages.tick(); } return s.quits; };
  return s;
}

test('closing the window ends the app within seconds, without asking Windows', async () => {
  const s = setup();
  const gone = s.pages.connected('a', PC);
  assert.strictEqual(await s.run(300), 0);
  s.pages.closed('a'); gone();
  assert.strictEqual(await s.run(2), 0);
  assert.strictEqual(await s.run(4), 1);
  assert.strictEqual(s.asked, 0);
  assert.strictEqual(await s.run(60), 1); // once
});

test('a reload keeps the app running, in a raid too', async () => {
  for (const raid of [false, true]) {
    const s = setup({ raid, open: false });
    const gone = s.pages.connected('a', PC);
    await s.run(5);
    s.pages.closed('a'); gone();
    await s.run(2);
    s.pages.opened('b', PC); // the new page has loaded its first script, tarkov.dev is slow
    await s.run(5);
    s.pages.connected('b', PC);
    assert.strictEqual(await s.run(300), 0);
  }
});

test('two windows: the app ends with the last one', async () => {
  const s = setup();
  const a = s.pages.connected('a', PC), b = s.pages.connected('b', PC);
  s.pages.closed('a'); a();
  assert.strictEqual(await s.run(120), 0);
  s.pages.closed('b'); b();
  assert.strictEqual(await s.run(10), 1);
});

test('a page the browser put to sleep: the window is still there, so the app stays, raid or not', async () => {
  for (const raid of [false, true]) {
    const s = setup({ raid, open: true });
    const gone = s.pages.connected('a', PC);
    gone(); // no goodbye
    assert.strictEqual(await s.run(3 * 3600), 0);
    assert.ok(s.asked > 0 && s.asked < 500, `asked Windows ${s.asked} times`);
    s.open = false; // then closed without ever waking up
    assert.strictEqual(await s.run(60), 1);
  }
});

test("a dropped page and no answer from Windows: the app stays through a raid, and half an hour after", async () => {
  const s = setup({ raid: true, open: () => { throw new Error('no PowerShell'); } });
  s.pages.connected('a', PC)();
  assert.strictEqual(await s.run(3600), 0);
  s.raid = false;
  assert.strictEqual(await s.run(60), 1);
  const s1 = setup();
  s1.pages.connected('a', PC)();
  assert.strictEqual(await s1.run(25 * 60), 0);
  assert.strictEqual(await s1.run(6 * 60), 1);
  // One window asleep and the other closed: the sleeping one still counts.
  const s2 = setup({ open: true });
  s2.pages.connected('a', PC)();
  const b = s2.pages.connected('b', PC); s2.pages.closed('b'); b();
  assert.strictEqual(await s2.run(3600), 0);
});

test('in a raid Windows has to agree twice before the app ends', async () => {
  const s = setup({ raid: true, open: true });
  const gone = s.pages.connected('a', PC);
  s.pages.closed('a'); gone();
  assert.strictEqual(await s.run(120), 0); // it said goodbye, but the window is there
  s.open = false;
  await s.run(60);
  assert.strictEqual(s.quits, 1);
  const s2 = setup({ raid: true });
  let n = 0; s2.open = () => ++n > 1; // one wrong answer
  s2.pages.connected('a', PC)();
  assert.strictEqual(await s2.run(600), 0);
});

test('a page coming back while Windows is being asked wins', async () => {
  const s = setup();
  s.pages.connected('a', PC)();
  s.open = () => { s.pages.connected('a', PC); return false; };
  assert.strictEqual(await s.run(600), 0);
});

test('after the PC slept, every wait starts over', async () => {
  const s = setup({ open: false });
  const gone = s.pages.connected('a', PC);
  gone();
  s.t += 8 * 3600e3;
  await s.pages.tick();
  assert.strictEqual(s.quits + s.asked, 0);
  await s.run(5);
  s.pages.connected('a', PC);
  assert.strictEqual(await s.run(600), 0);
});

test('after an update: the open window comes back, or the app ends if it was closed meanwhile', async () => {
  const s = setup({ open: true });
  s.pages.expect();
  await s.run(3);
  const old = s.pages.connected(null, TAB); // the old version's page has no id and reloads
  await s.run(2); old();
  s.pages.connected('n', PC);
  assert.strictEqual(await s.run(600), 0);
  const s2 = setup({ open: false });
  s2.pages.expect();
  assert.strictEqual(await s2.run(50), 0);
  assert.strictEqual(await s2.run(30), 1);
});

test('a phone keeps the app while it is connected, and through a raid when it drops off', async () => {
  const s = setup({ open: false });
  const phone = s.pages.connected('p', PHONE), pc = s.pages.connected('a', PC);
  s.pages.closed('a'); pc();
  assert.strictEqual(await s.run(3600), 0);
  s.raid = true; phone(); // locked in a pocket
  assert.strictEqual(await s.run(3600), 0);
  s.raid = false;
  assert.strictEqual(await s.run(60), 1);
});

test('a browser tab: closing it ends the app, losing sight of it does not, for half an hour', async () => {
  const s = setup({ open: false });
  const tab = s.pages.connected('t', TAB);
  tab();
  assert.strictEqual(await s.run(25 * 60), 0);
  s.pages.closed('t');
  assert.strictEqual(await s.run(10), 1);
  // Never came back: kept through a raid, given up after.
  const s2 = setup({ raid: true });
  s2.pages.connected('t', TAB)();
  assert.strictEqual(await s2.run(7200), 0);
  s2.raid = false;
  assert.strictEqual(await s2.run(30), 1);
});

test('no page has ever been open: the app stays', async () => {
  const s = setup({ open: false });
  assert.strictEqual(await s.run(3600), 0);
});
