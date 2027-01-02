'use strict';
// The raid's extract list in Chrome, with live map data: a made-up game and a stand-in for the Windows helper bring
// up the real picture of the list, and the page reads it and lights the extracts up. Then every extract and transit
// name of every map is drawn as a list, read and matched. PICKER_SHOTS=1 prints pictures too.
// Starts its own copy of the app. Usage: node test/browser-extracts.js [ignored] CHROME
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
const LIST = fs.readFileSync(path.join(__dirname, 'fixtures', 'extract-list.png'));
const RED = fs.readFileSync(path.join(__dirname, 'fixtures', 'extract-list-red.png'));

class FakeHelper extends EventEmitter {
  async watchList(ms) { return { status: ms ? 'on' : 'off', looks: 0, cost: 0 }; }
  async watchEnd(ms) { return { status: ms ? 'on' : 'off', looks: 0, cost: 0 }; }
  async capture(which, file) { fs.writeFileSync(file, this.picture); return { picked: which, size: '' }; }
  stop() {}
}
(async () => {
  const chrome = process.argv.at(-1), root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-exlist-')), data = path.join(root, 'data');
  const game = new FakeGame(root).launch(Date.now(), 'PvpSeason');
  const settings = new Settings(data);
  settings.update({ logsPath: game.logs, screenshotsPath: game.shots, shotReminder: false });
  const helper = new FakeHelper(), log = { warn: m => console.log(`app: ${m}`), info() {} };
  helper.picture = LIST;
  const capturer = new Capturer({ store: new CaptureStore(path.join(data, 'caps')), helper, platform: 'win32', log });
  const server = createApp({ settings, progress: new Progress(data), td: new TarkovDev({ cacheDir: path.join(data, 'cache') }), capturer, log });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const open = async (w, h) => {
    const page = await browser.newPage();
    page.on('pageerror', e => bad.push(`page error: ${e.message}`));
    await page.setViewport({ width: w, height: h, isMobile: w < 500, hasTouch: w < 500 });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
    return page;
  };
  const shot = async (page, name) => { if (process.env.PICKER_SHOTS) console.log(`TABSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 72 })}`); };
  const look = page => page.evaluate(() => ({ map: app.viewMap, on: [...document.querySelectorAll('#map .ex.mine')].map(e => [...e.childNodes].filter(n => n.className !== 'ex-need').map(n => n.textContent).join('').trim()).sort(), faint: document.querySelectorAll('#map .ex.not-mine').length,
    panel: document.querySelector('.ex-mine')?.innerText.replace(/\s+/g, ' ') || '', hint: !!document.querySelector('.ex-hint'), watch: app.state.extracts?.watch.status }));
  const until = async (page, fn, ms = 20000) => { const end = Date.now() + ms; let s; do { s = await look(page); if (fn(s)) return s; await wait(100); } while (Date.now() < end); return s; };

  const page = await open(1600, 1000), phone = await open(390, 844);
  let s = await look(page);
  check(!s.on.length && !s.faint && !s.panel && !s.hint, 'nothing about it before a raid');
  game.loading(Date.now(), 'bigmap', 'LIST01').started(Date.now());
  s = await until(page, x => x.map === 'customs' && x.watch === 'on' && x.hint);
  check(s.hint && s.watch === 'on', 'in raid, the sidebar says to bring up the list');
  check(!await page.$eval('#layer-scav', e => e.checked), 'Scav extracts are not ticked');
  let t0 = Date.now();
  helper.emit('list', true);
  s = await until(page, x => x.on.length);
  console.log(`From the list coming up to the marks: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await wait(3000); helper.emit('list', false);
  s = await look(page);
  const names = ['Administration Gate', 'Boiler Room Basement (Co-op) ??:??:??', 'Railroad to Port', 'Railroad to Tarkov', 'Transit to Factory', 'Transit to Interchange', 'Transit to Reserve', 'Transit to Shoreline'];
  check(JSON.stringify([...new Set(s.on)]) === JSON.stringify(names), `the eight on his list are lit up, Scav ones too: ${s.on.join(' | ')}`);
  check(s.faint > 0, `${s.faint} others are faint`);
  check(/EXIT04 Boiler Room Basement \(Co-op\) \?\?:\?\?:\?\?/.test(s.panel) && !/Couldn't/.test(s.panel), `sidebar: ${s.panel}`);
  await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds([...document.querySelectorAll('.none'), ...mapView.placed.filter(x => x.m.options.mine).map(x => x.m.getLatLng())]).pad(0.12), { animate: false }));
  await wait(1200); await shot(page, 'extracts-desk');
  const pop = await page.evaluate(async () => { const m = mapView.placed.find(x => x.m.options.mine && /Boiler/.test(x.m.getElement().innerText)).m; m.openPopup(); await new Promise(r => setTimeout(r, 300)); return $('.leaflet-popup-content').innerText.replace(/\s+/g, ' '); });
  check(/Boiler Room Basement \(Co-op\) \?\?:\?\?:\?\? PMC \+ Scav/.test(s.panel) && await page.evaluate(() => [...document.querySelectorAll('#map .ex.mine')].some(e => /Boiler/.test(e.innerText) && /PMC \+ Scav/.test(e.querySelector('.ex-need')?.innerText))), 'what the co-op extract needs is on its mark and in the list');
  check(/as EXIT04/.test(pop) && /\?\?:\?\?:\?\?/.test(pop), `its popup: ${pop}`);
  const p = await until(phone, x => x.on.length === s.on.length);
  check(p.on.length === s.on.length, 'the phone shows the same');
  await phone.evaluate(() => mapView.map.fitBounds(L.latLngBounds(mapView.placed.filter(x => x.m.options.mine).map(x => x.m.getLatLng())).pad(0.1), { animate: false }));
  await wait(800); await shot(phone, 'extracts-phone');
  await page.bringToFront();
  // Another map on screen: none of it there.
  await page.evaluate(() => showMap('woods')); s = await until(page, x => x.map === 'woods');
  check(!s.on.length && !s.faint && !s.panel, 'another map shows nothing of it');
  await page.evaluate(() => showMap('customs')); s = await until(page, x => x.map === 'customs' && x.on.length);
  check(s.on.length >= 8, 'and back on Customs it is there again');
  await page.click('[data-clear-extracts]'); s = await until(page, x => !x.on.length);
  check(!s.on.length && !s.faint && s.hint, 'Clear takes the marks off');
  helper.emit('list', true); s = await until(page, x => x.on.length); await wait(1500); helper.emit('list', false);
  check(s.on.length >= 8, 'bringing the list up again reads it again');
  // Railroad to Port goes red: dark red on the map, the other seven as they were; and back again.
  helper.picture = Buffer.from(await page.evaluate(async src => {
    const img = await loadImage(src), c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 68, 505, 58);
    for (let i = 0; i < d.data.length; i += 4) { const l = Math.max(d.data[i], d.data[i + 1], d.data[i + 2]); if (l > 24) { const k = Math.min(1, (l - 18) / 180); d.data[i] = 18 + 150 * k; d.data[i + 1] = d.data[i + 2] = 18 + 25 * k; } }
    x.putImageData(d, 0, 68); return c.toDataURL('image/png').split(',')[1];
  }, `data:image/png;base64,${LIST.toString('base64')}`), 'base64');
  const reds = () => page.evaluate(() => [...document.querySelectorAll('#map .ex.mine.red')].map(e => [...e.childNodes].filter(n => n.className !== 'ex-need').map(n => n.textContent).join('').trim()));
  const redUntil = async n => { const end = Date.now() + 20000; let r; do { r = await reds(); if (r.length === n) break; await wait(100); } while (Date.now() < end); return r; };
  helper.emit('list', true);
  let red = await redUntil(1); s = await look(page);
  check(red.join() === 'Railroad to Port' && s.on.length >= 8 && /not available/.test(s.panel), `a red row is dark red on the map: ${red}`);
  await wait(800); await shot(page, 'extracts-red'); helper.emit('list', false);
  helper.picture = LIST; helper.emit('list', true); red = await redUntil(0); await wait(1500); helper.emit('list', false);
  check(!red.length && (await look(page)).on.length >= 8, 'and lit up again once it is no longer red');
  game.over(Date.now(), 'bigmap', 'LIST01');
  s = await until(page, x => !x.on.length && x.watch === 'off');
  check(!s.on.length && !s.faint && !s.panel && s.watch === 'off', 'the raid is over: marks gone, not looking any more');
  // His PMC's list with two closed extracts and a clock (Dec 27).
  helper.picture = RED;
  game.loading(Date.now(), 'bigmap', 'LIST02').started(Date.now());
  await until(page, x => x.watch === 'on' && x.hint);
  helper.emit('list', true);
  s = await until(page, x => new Set(x.on).size >= 12); await wait(2500); helper.emit('list', false);
  s = await look(page);
  const marks = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#map .ex.mine')].map(e => [e.childNodes[0].textContent.trim(), { red: e.classList.contains('red'), why: e.querySelector('.ex-why')?.textContent || '', clock: e.querySelector('.ex-ask')?.textContent || '', needs: e.querySelector('.ex-need')?.innerText || '' }])));
  let m = await marks();
  console.log(JSON.stringify(m)); console.log(s.panel);
  check(JSON.stringify(Object.keys(m).sort()) === JSON.stringify(['Gate Near Medblock', 'Railroad Passage (Flare)', 'Railroad to Reserve', 'Trailer Park', 'Transit to Factory', 'Transit to Interchange', 'Transit to Reserve', 'Transit to Shoreline', 'UN Checkpoint', 'UN Dorms V-Ex', 'ZB-1011', 'ZB-1013']), 'all twelve on his second list have their mark');
  check(Object.keys(m).filter(n => m[n].red).sort().join() === 'UN Checkpoint,UN Dorms V-Ex' && ['UN Checkpoint', 'UN Dorms V-Ex'].every(n => m[n].why === 'Hostile to UN Force'), 'the two closed ones are dark red with the reason, the one with the red clock is not');
  check(/^\d:\d\d$/.test(m['Railroad to Reserve']?.clock), `a clock that doesn't fit the players' word is only a clock: ${m['Railroad to Reserve']?.clock}`);
  // Now 7:36 into the raid, as on his picture: then it does fit.
  await page.evaluate(() => { app.state.raid.liveAt = Math.min(...app.state.extracts.rows.filter(r => r.at).map(r => r.at)) - 456e3; drawOverlays(); }); m = await marks();
  const c1 = m['Railroad to Reserve']?.clock; await wait(3100); m = await marks(); const c2 = m['Railroad to Reserve']?.clock;
  const sec = c => { const x = /^opens in (\d+):(\d\d)$/.exec(c || ''); return x ? x[1] * 60 + Number(x[2]) : NaN; };
  check(sec(c1) <= 147 && sec(c1) > 120 && sec(c1) - sec(c2) >= 2 && sec(c1) - sec(c2) <= 5, `its clock runs down on the map: ${c1}, 3 s later ${c2}`);
  check(m['ZB-1011']?.clock === '??:??:??' && /EXFIL01 UN Dorms V-Ex/.test(s.panel) && /Red in the game: Hostile to UN Force/.test(s.panel), 'and the sidebar says the same');
  const said = await page.evaluate(async () => { const out = []; for (const n of ['UN Checkpoint', 'Railroad to Reserve']) { const m = mapView.placed.find(x => x.m.options.mine && x.m.getElement().innerText.startsWith(n)).m; m.openPopup(); await new Promise(r => setTimeout(r, 300)); out.push($('.leaflet-popup-content').innerText.replace(/\s+/g, ' ')); m.closePopup(); } return out; });
  check(/It says: Hostile to UN Force\./.test(said[0]) && /ends 10 minutes into the raid/.test(said[1]), `popups: ${said.join(' || ')}`);
  await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds(mapView.placed.filter(x => x.m.options.mine).map(x => x.m.getLatLng())).pad(0.12), { animate: false }));
  await wait(1200); await shot(page, 'extracts-closed');
  await phone.bringToFront(); await phone.evaluate(() => mapView.map.fitBounds(L.latLngBounds(mapView.placed.filter(x => x.m.options.mine).map(x => x.m.getLatLng())).pad(0.1), { animate: false }));
  await wait(800); await shot(phone, 'extracts-closed-phone'); await page.bringToFront();
  game.over(Date.now(), 'bigmap', 'LIST02');
  s = await until(page, x => !x.on.length && x.watch === 'off');
  check(!capturer.store.list().length, 'no picture is left on the disk');

  // Every name of every map, ten to a list, drawn the way the game lays it out.
  for (const mode of ['pvp-season', 'regular']) {
    await fetch(`${base}/api/mode`, { method: 'POST', body: JSON.stringify({ mode }) });
    await page.waitForFunction(m => app.mode === m && app.maps.length && app.tasks.length, { timeout: 90000 }, mode);
    await wait(1500);
    const r = await page.evaluate(async () => {
      const out = { rows: 0, right: 0, none: [], wrong: [], maps: 0, twins: [], nospot: [], reds: [] };
      for (const m of app.maps) {
        if (viewOf(m.normalizedName) !== m.normalizedName || !metaFor(m.normalizedName)) continue;
        const marks = extractMarksOf(m.normalizedName);
        out.nospot.push(...marks.filter(x => !x.onMap).map(x => `${m.name}: ${x.names[0]}`));
        const all = [...new Map(marks.flatMap(x => x.names.map(n => [`${x.kind}|${n}`, { kind: x.kind, name: n }]))).values()];
        if (!all.length) continue;
        out.maps++;
        for (let at = 0; at < all.length; at += 10) {
          const part = all.slice(at, at + 10), c = document.createElement('canvas');
          c.width = 680; c.height = 860;
          const x = c.getContext('2d');
          x.fillStyle = '#3a3a34'; x.fillRect(0, 0, 680, 860);
          x.fillStyle = 'rgb(94,184,114)'; x.fillRect(16, 5, 493, 60);
          x.fillStyle = '#121313'; x.fillRect(512, 5, 160, 60); x.font = '600 26px "Liberation Sans", Arial'; x.textBaseline = 'middle'; x.fillText('Find an extraction point', 74, 36);
          let top = 67.6;
          part.forEach((e, i) => {
            const y = top, red = e.kind === 'exit' && i % 4 === 1, tall = red ? 92.6 : 60;
            top += tall + 2.6;
            x.fillStyle = '#121313'; x.fillRect(16, y, 493, tall); x.fillRect(512, y, 160, tall);
            if (red) { x.font = 'italic 21px "Liberation Sans", Arial'; x.fillStyle = 'rgb(186,47,43)'; x.fillText('Hostile to UN Force', 32, y + 62); }
            x.font = '700 24px "DejaVu Sans Mono", monospace'; x.fillStyle = red ? 'rgb(186,47,43)' : e.kind === 'transit' ? '#d99673' : '#b9c3ca';
            const label = `${e.kind === 'transit' ? 'TRANSIT' : at ? 'EXFIL' : 'EXIT'}${String(i + 1).padStart(2, '0')}`; x.fillText(label, 32, y + 31);
            x.font = '21px "Liberation Sans", Arial'; x.fillStyle = '#b4bcc2'; x.fillText(e.name, Math.max(146, 32 + 15 * label.length + 8), y + 31, 340);
          });
          const read = await readExtractImage(c), got = matchExtractRows(read?.rows || [], marks);
          part.forEach((e, i) => {
            const g = got[i], same = g?.keys.length && marks.some(k => g.keys.includes(k.key) && k.names.some(n => exNorm(n) === exNorm(e.name)));
            const red = e.kind === 'exit' && i % 4 === 1;
            if (!!g?.red !== red || (red ? exAlike(g.reason || '', 'Hostile to UN Force') < 0.8 : g?.reason)) out.reds.push(`${m.name}: ${e.name} red ${g?.red}, reason "${g?.reason}"`);
            out.rows++;
            if (same) out.right++; else (g?.keys.length ? out.wrong : out.none).push(`${m.name}: ${e.name} read as "${g?.raw}"${g?.place ? `, put on ${g.place}` : ''}`);
          });
        }
      }
      return out;
    });
    console.log(`${mode}: ${r.right} of ${r.rows} names on ${r.maps} maps found their place. Without a spot on tarkov.dev: ${r.nospot.join('; ') || 'none'}`);
    for (const x of r.none) console.log(`  left out: ${x}`);
    check(!r.wrong.length, `${mode}: no name lands on another place ${r.wrong.join('; ')}`);
    check(!r.reds.length, `${mode}: the closed ones are told with their reason, and no others ${r.reds.join('; ')}`);
    check(r.rows > 80 && r.right / r.rows > 0.95, `${mode}: nearly every name is found`);
  }
  await browser.close(); server.stopAll(); server.close();
  if (bad.length) { console.error(`${bad.length} problems: ${bad.join(' | ')}`); process.exit(1); }
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
