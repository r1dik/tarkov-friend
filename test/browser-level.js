'use strict';
// The PMC level after a raid in Chrome, with live data: a made-up game and a stand-in for the Windows helper bring up
// the user's own end-of-raid screens, and the page reads the level. LEVEL_SHOTS=folder saves pictures.
// Starts its own copy of the app. Usage: node test/browser-level.js [ignored] CHROME
const puppeteer = require('puppeteer-core');
const fs = require('fs'), os = require('os'), path = require('path');
const { EventEmitter } = require('events');
const { FakeGame } = require('./helpers/raid');
const { Capturer, CaptureStore } = require('../lib/capture');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const wait = ms => new Promise(r => setTimeout(r, ms));
const bad = [], check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const FIRST = fs.readFileSync(path.join(__dirname, 'fixtures', 'end-first.png')), EXPERIENCE = fs.readFileSync(path.join(__dirname, 'fixtures', 'end-experience.png'));

class FakeHelper extends EventEmitter {
  async watchList(ms) { return { status: ms ? 'on' : 'off', looks: 0, cost: 0 }; }
  async watchEnd(ms) { return { status: ms ? 'on' : 'off', looks: 0, cost: 0 }; }
  async capture(which, file) { fs.writeFileSync(file, this.picture); return { picked: which, size: '' }; }
  stop() {}
}
(async () => {
  const chrome = process.argv.at(-1), root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-level-')), data = path.join(root, 'data');
  const game = new FakeGame(root).launch(Date.now(), 'PvpSeason').menu(Date.now());
  const settings = new Settings(data);
  settings.update({ logsPath: game.logs, screenshotsPath: game.shots, shotReminder: false, profiles: { 'pvp-season': { playerLevel: 15 } } });
  const helper = new FakeHelper(), log = { warn: m => console.log(`app: ${m}`), info() {} };
  const td = process.env.TF_TEST_DATA ? new TarkovDev({ cacheDir: path.join(data, 'cache'), fetchImpl: require('./fixtures/graphql').makeFetch({ calls: [] }), log }) : new TarkovDev({ cacheDir: path.join(data, 'cache') });
  const capturer = new Capturer({ store: new CaptureStore(path.join(data, 'caps')), helper, platform: 'win32', log });
  const server = createApp({ settings, progress: new Progress(data), td, capturer, log });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] }), page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  await page.setViewport({ width: 1400, height: 900 });
  await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps?.length && app.tasks?.length && app.mode === 'pvp-season', { timeout: 60000 });
  await page.evaluate(() => { window.said = []; const t = toast; toast = (s, k) => { said.push(s); t(s, k); }; showTab('settings'); });
  const look = () => page.evaluate(() => ({ box: $('[data-profile="playerLevel"]').value, has: profile().playerLevel, note: $('#raid-level-note').hidden ? '' : $('#raid-level-note').innerText, status: $('#raid-level-status').innerText, said, skill: $('[data-profile="hideoutManagement"]').value, x: app.state.raidLevel }));
  const until = async (fn, ms = 10000) => { const end = Date.now() + ms; let s; do { s = await look(); if (fn(s)) return s; await wait(50); } while (Date.now() < end); return s; };
  const shot = async name => { if (process.env.LEVEL_SHOTS) { await page.evaluate(() => $('[data-profile="playerLevel"]').scrollIntoView({ block: 'center' })); await page.screenshot({ path: path.join(process.env.LEVEL_SHOTS, `${name}.png`) }); } };

  let s = await look();
  check(s.box === '15' && !s.note && /next raid/.test(s.status), `before a raid: ${s.status}`);
  game.loading(Date.now(), 'bigmap', 'LEVEL1').started(Date.now());
  s = await until(x => x.x.watch.status === 'on');
  check(/Looking/.test(s.status), 'looks during the raid');
  await page.evaluate(() => { $('[data-profile="hideoutManagement"]').value = 7; });
  game.over(Date.now(), 'bigmap', 'LEVEL1'); await wait(1200);
  helper.picture = FIRST;
  let t0 = Date.now(); helper.emit('endscreen', true);
  s = await until(x => x.box === '16');
  console.log(`From the screen coming up to the level: ${Date.now() - t0} ms`);
  check(s.box === '16' && s.has === 16 && /It was 15/.test(s.note), `first screen: ${s.box}, ${s.note}`);
  check(s.skill === '7', 'what he was typing beside it stays');
  check(s.said.some(t => /PvP season character is level 16 now \(it was 15\)/.test(t)), `told: ${s.said.at(-1)}`);
  await shot('level-read');
  helper.picture = EXPERIENCE; await wait(2500); helper.emit('endscreen', false);
  check((await look()).box === '16', 'the experience screen says the same');
  await page.click('[data-raid-level="undo"]');
  s = await until(x => x.box === '15');
  check(s.box === '15' && !s.note, 'and back by hand');

  // Far from what the app has: one picture with one number waits, the screen with both levels settles it.
  await page.evaluate(() => saveSetting({ profiles: { 'pvp-season': { playerLevel: 40 } } }));
  game.loading(Date.now(), 'bigmap', 'LEVEL2').started(Date.now()); await until(x => x.x.watch.status === 'on'); game.menu(Date.now()); await wait(1200);
  helper.picture = FIRST; helper.emit('endscreen', true); await wait(1500); helper.emit('endscreen', false);
  s = await until(x => x.note && x.said.some(t => /seems to say level 16/.test(t)));
  check(s.box === '40' && /Use 16/.test(s.note), `far off: ${s.note}`);
  await shot('level-waits');
  helper.picture = EXPERIENCE; helper.emit('endscreen', true); s = await until(x => x.box === '16'); helper.emit('endscreen', false);
  check(s.box === '16' && s.has === 16, 'the screen with both levels settles it');
  await wait(300);
  check(!capturer.store.list().length, 'no picture is left');
  await browser.close(); server.stopAll(); server.close();
  console.log(bad.length ? `FAILED: ${bad.join('; ')}` : 'All good');
  process.exit(bad.length ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
