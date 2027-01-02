'use strict';
// The key boxes in real Chrome, with real key presses: on the Loot tab a key is saved and on as soon as it's
// pressed (the user, Dec 27: a box that held Ctrl+1 and said Off), says why when it can't be used, is still there
// after a restart, and Escape or Backspace turns it off. In Settings the screenshot key is saved with its button.
// Setting .value or firing a change event from here would hide the fault, so nothing does.
//   node test/browser-hotkeys.js CHROME       runs its own app with a stand-in for the Windows helper, no connection needed
//   node test/browser-hotkeys.js URL CHROME   presses Ctrl+1 in a running app (the real exe) and checks it says On
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const puppeteer = require('puppeteer-core');

const args = process.argv.slice(2), chrome = args[args.length - 1], url = args.length > 1 ? args[0] : null;
const bad = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };

async function chord(page, box, ...keys) {
  await page.click(box);
  for (const k of keys.slice(0, -1)) await page.keyboard.down(k);
  await page.keyboard.press(keys[keys.length - 1]);
  for (const k of keys.slice(0, -1).reverse()) await page.keyboard.up(k);
}
const CHECK = '[data-setting="lootCheckHotkey"]', SCAN = '[data-setting="lootScanHotkey"]';
const says = (page, sel, want, ms = 30000) => page.waitForFunction((s, w) => new RegExp(w).test(document.querySelector(s).textContent), { timeout: ms }, sel, want.source).then(() => true, () => false);
const text = (page, sel) => page.$eval(sel, e => e.textContent);
async function open(browser, base) {
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.state && app.settings && typeof lootHotkeyHint === 'function', { timeout: 60000 });
  await page.click('.tabs button[data-tab="loot"]');
  await new Promise(r => setTimeout(r, 500));
  return page;
}
const saved = base => fetch(`${base}/api/settings`).then(r => r.json());

async function ownApp(browser) {
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const { Capturer, CaptureStore } = require('../lib/capture');
  const fx = require('./fixtures/graphql');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-keys-'));
  // Stands in for the Windows helper: F12 is another program's.
  const start = async () => {
    const helper = Object.assign(new EventEmitter(), { proc: {}, keys: {},
      async setHotkeys(keys) { this.keys = keys; await new Promise(r => setTimeout(r, 150)); return Object.fromEntries(Object.entries(keys).map(([id, k]) => [id, k.vk !== 0x7b])); },
      async setHover(ms) { return ms ? 'on' : 'off'; }, async watchList() { return { status: 'off' }; }, stop() {} });
    const settings = new Settings(dir);
    const capturer = new Capturer({ store: new CaptureStore(path.join(dir, 'caps')), helper, log: { warn() {} } });
    const td = new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
    const server = createApp({ settings, progress: new Progress(dir), td, capturer, log: { warn() {} } });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    return { base: `http://127.0.0.1:${server.address().port}`, helper, stop: () => { server.stopAll?.(); server.closeAllConnections?.(); server.close(); } };
  };
  let a = await start(), page = await open(browser, a.base);
  check(await text(page, '#loot-check-status') === 'Off', 'a fresh Loot tab says Off');
  await chord(page, CHECK, 'Control', '1');
  check(await page.$eval(CHECK, e => e.value) === 'Ctrl+1', 'the box shows Ctrl+1');
  check(await says(page, '#loot-check-status', /^On$/), 'pressing Ctrl+1 turns it on, with the box still picked');
  check((await saved(a.base)).lootCheckHotkey === 'Ctrl+1' && a.helper.keys[2]?.vk === 0x31, 'and saves it and hands it to Windows');
  check(/^Ready\. Ctrl\+1 checks the item/.test(await text(page, '#loot-status')) || !(await page.evaluate(() => lootUi.ready)), 'the line under it names the key');
  // The second key straight after the first, without waiting.
  await chord(page, SCAN, 'Control', 'Shift', 'F2');
  await chord(page, CHECK, 'Control', '2');
  check(await says(page, '#loot-scan-status', /^On$/) && await says(page, '#loot-check-status', /^On$/), 'two keys set right after each other are both on');
  let s = await saved(a.base);
  check(s.lootScanHotkey === 'Ctrl+Shift+F2' && s.lootCheckHotkey === 'Ctrl+2', `and both are saved (${s.lootCheckHotkey}, ${s.lootScanHotkey})`);
  await chord(page, SCAN, 'Control', '2');
  check(await says(page, '#loot-scan-status', /already set for another hotkey/), 'the same keys twice: says so');
  await chord(page, SCAN, 'F12');
  check(await says(page, '#loot-scan-status', /used by another program/), "another program's key: says so");
  await chord(page, SCAN, '3');
  check(await says(page, '#loot-scan-status', /on its own/), 'a number on its own: says why not');
  await chord(page, SCAN, 'F8');
  check(await says(page, '#loot-scan-status', /^On$/), 'and a good key after that is on');
  // Closed and started again.
  await page.close(); a.stop();
  a = await start(); page = await open(browser, a.base);
  check(await says(page, '#loot-check-status', /^On$/) && await page.$eval(CHECK, e => e.value) === 'Ctrl+2', 'after a restart the check key is still there and on');
  check(await says(page, '#loot-scan-status', /^On$/) && await page.$eval(SCAN, e => e.value) === 'F8', 'and the scan key');
  await chord(page, CHECK, 'Escape');
  await chord(page, SCAN, 'Backspace');
  check(await says(page, '#loot-check-status', /^Off$/) && await says(page, '#loot-scan-status', /^Off$/), 'Escape and Backspace turn them off');
  s = await saved(a.base);
  check(s.lootCheckHotkey === '' && s.lootScanHotkey === '' && !Object.keys(a.helper.keys).length, 'and that is saved');
  // The screenshot key in Settings goes with the Save button.
  await page.click('.tabs button[data-tab="settings"]');
  await chord(page, '#capture-hotkey', 'Control', 'Shift', 'F9');
  await page.$eval('#settings-form button[type="submit"], #settings-form button:not([type])', b => b.scrollIntoView());
  await page.click('#settings-form button[type="submit"], #settings-form button:not([type])');
  for (let i = 0; i < 40 && a.helper.keys[1]?.vk !== 0x78; i++) await new Promise(r => setTimeout(r, 100));
  check((await saved(a.base)).captureHotkey === 'Ctrl+Shift+F9' && a.helper.keys[1]?.vk === 0x78, 'the screenshot key in Settings is saved and on with Save');
  await page.close(); a.stop();
  fs.rmSync(dir, { recursive: true, force: true });
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  if (url) {
    const page = await open(browser, url);
    await chord(page, CHECK, 'Control', '1');
    const on = await says(page, '#loot-check-status', /^On$/, 60000);
    check(on, `Ctrl+1 pressed in the box: ${await text(page, '#loot-check-status')}`);
    check((await saved(url)).lootCheckHotkey === 'Ctrl+1', 'and it is saved');
  } else await ownApp(browser);
  await browser.close();
  console.log(bad.length ? `FAIL hotkey boxes: ${bad.join(' / ')}` : 'ok   hotkey boxes');
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
