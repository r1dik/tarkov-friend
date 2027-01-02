'use strict';
// The spawn mark, the dotted path and the raid start reminder in Chrome, with live map data and a made-up game: the
// app reads real files (logs and empty pictures with the game's kind of names) from folders this makes.
// PICKER_SHOTS=1 prints pictures too. Usage: node test/browser-path.js URL CHROME
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FakeGame } = require('./helpers/raid');
const MIN = 60e3, wait = ms => new Promise(r => setTimeout(r, ms));
const bad = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
// Rough ways through three maps: x, z and the heights to look in. Each point is the nearest real loot spot or spawn.
const WAYS = {
  customs: { id: 'bigmap', at: [[600, -60], [500, -40], [400, -20], [300, 40], [222, 150, 0, 2.6], [225, 150, 2.8, 5.6], [225, 150, 5.8, 9], [200, 150, 2.8, 5.6], [130, 80], [40, 30], [-60, -20]] },
  'the-lab': { id: 'laboratory', at: [[-130, -300, -0.8, 2.9], [-160, -330, -0.8, 2.9], [-180, -370, -0.8, 2.9], [-180, -390, 3.1, 9], [-210, -360, 3.1, 9], [-240, -330, 3.1, 9], [-230, -310, -0.8, 2.9], [-200, -290, -9, -1], [-160, -280, -9, -1]] },
  reserve: { id: 'RezervBase', at: [[200, -100], [100, -60], [40, -20, -1, 1.5], [-60, 10], [-130, 60, -3.4, -0.7], [-130, 60, 2.3, 4.9], [-110, 90], [-100, 60, -30, -8], [-120, 100, -30, -8]] },
};
(async () => {
  const [base, chrome] = process.argv.slice(2);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-fake-game-'));
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
  const point = (n, g) => post('/api/settings', { logsPath: g.logs, screenshotsPath: g.shots }).then(() => n);
  const { maps } = await fetch(`${base}/api/maps?mode=regular`).then(r => r.json());
  const way = async name => {
    const m = maps.find(x => x.normalizedName === name), used = [];
    const loose = await fetch(`${base}/api/maps/valuables?mode=regular&map=${name}&min=1`).then(r => r.json());
    const spots = [...m.pmcSpawns, ...m.loot, ...(loose.spots || [])].map(s => s.position);
    return WAYS[name].at.map(([x, z, lo = -50, hi = 50], i) => {
      const from = i ? spots.slice(m.pmcSpawns.length) : m.pmcSpawns.map(s => s.position).filter(p => p.y >= lo && p.y < hi);
      const p = from.filter(p => p.y >= lo && p.y < hi && !used.some(u => Math.hypot(u.x - p.x, u.z - p.z) < 6)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
      if (!p) throw new Error(`${name}: no real spot near stop ${i + 1}`);
      used.push(p);
      return [p.x, p.y, p.z];
    });
  };
  const yaw = (a, b) => Math.atan2(b[0] - a[0], b[2] - a[2]) * 180 / Math.PI;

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
  const look = page => page.evaluate(() => ({ map: app.viewMap, stops: document.querySelectorAll('#map .path-stop').length, lines: mapView.path?.lines.length || 0, first: $('#map .path-stop.first span')?.textContent || '',
    tags: [...document.querySelectorAll('#map .path-stop b')].map(b => b.textContent).filter(Boolean), me: !!mapView.layers.me, reminder: !$('#shot-reminder').hidden, dings: window.dings }));
  const until = async (page, fn, ms = 8000) => { const end = Date.now() + ms; let s; do { s = await look(page); if (fn(s)) return s; await wait(100); } while (Date.now() < end); return s; };

  // ---- a raid as it happens
  const game = new FakeGame(path.join(root, 'live')).launch();
  await point('live', game);
  await post('/api/settings', { shotReminder: true, shotReminderSound: true });
  const page = await open(1600, 1000);
  await page.evaluate(() => { window.dings = 0; const real = playDing; playDing = () => { const on = real(); window.dings += on ? 1 : 0; return on; }; });
  await page.click('.brand');
  await page.evaluate(() => { app.settings.followRaidMap = true; });
  const c = await way('customs');
  let s = await look(page);
  check(!s.stops && !s.reminder, 'no path and no reminder before a raid');
  game.loading(Date.now(), 'bigmap', 'PATH01');
  s = await until(page, x => x.map === 'customs');
  check(s.map === 'customs' && !s.reminder, "the map switches to the raid's, with no reminder while it loads");
  game.started(Date.now());
  s = await until(page, x => x.reminder);
  check(s.reminder && s.dings === 1, `the raid starts: the reminder shows and the sound plays once (${JSON.stringify(s)})`);
  await wait(500); await shot(page, 'reminder-desk');
  game.shot(Date.now(), c[0], yaw(c[0], c[1]));
  s = await until(page, x => x.stops);
  check(s.stops === 1 && s.first === 'Spawn' && s.me && !s.reminder, `the first screenshot marks the spawn and closes the reminder (${JSON.stringify(s)})`);
  for (const i of [3, 4, 5]) { await wait(1100); game.shot(Date.now(), c[i], yaw(c[i - 1], c[i])); s = await until(page, x => x.stops === i - 1); }
  check(s.stops === 4 && s.lines === 3, `each later screenshot adds a stop and a line (${s.stops} stops, ${s.lines} lines)`);
  check(s.tags.includes('2F'), `going upstairs in the dorms is marked (${s.tags})`);
  const floor = () => page.evaluate(() => { const p = app.state.position, { b, f } = floorAt(metaFor(app.viewMap), p); return { on: mapView.floorSel.get(b?.key) === f, at: floorName(metaFor(app.viewMap), f, b), faint: mapView.path.lines.map(l => l.parts[1].options.opacity) }; });
  let f = await floor();
  check(f.on && f.at === '2nd Floor' && f.faint[2] < 1, `the dorms switch to his floor and the way up to it is fainter (${JSON.stringify(f)})`);
  // The last screenshot zoomed in on him, so the spawn may be out of view: out to the whole map first.
  await page.evaluate(() => fitWithNames(mapView.map, toBounds(metaFor(app.viewMap).bounds))); await wait(500);
  await page.click('#map .path-stop.first'); await wait(300);
  const pop = await page.evaluate(() => $('.leaflet-popup-content')?.innerText.replace(/\s+/g, ' ') || '');
  check(/^Spawn/.test(pop) && /Screenshot at/.test(pop), `the spawn's popup: ${pop}`);
  // The page is loaded again in the middle of the raid.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && mapView.path && mapView.svgEls, { timeout: 60000 }).catch(() => {});
  await wait(500);
  s = await look(page); f = await floor();
  check(s.stops === 4 && s.lines === 3 && s.first === 'Spawn' && !s.reminder && f.on, `reloading the page keeps the path and his floor (${JSON.stringify(s)})`);
  // The switch, and it stays as he left it.
  await page.click('#layer-path');
  s = await look(page);
  check(!s.stops && !s.lines && s.me, 'the switch hides the path and leaves his position');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && mapView.layers.me, { timeout: 60000 }).catch(() => {});
  check(!(await look(page)).stops, 'and it stays off when the page is opened again');
  await page.click('#layer-path');
  check((await look(page)).stops === 4, 'and brings it back');
  // Raid over, then the next one on the same map.
  game.over(Date.now(), 'bigmap', 'PATH01');
  await page.waitForFunction(() => app.state.raid?.ended, { timeout: 8000 }).catch(() => {});
  check((await look(page)).stops === 4, 'the path stays after the raid');
  const badge = () => page.evaluate(() => [$('#raid-badge').textContent, !$('#raid-timer').hidden && /left$/.test($('#raid-timer').textContent)]);
  let b = await badge();
  check(!/In raid/.test(b[0]) && !b[1], `the raid badge and clock go once the raid is over (${b})`);
  await wait(1100);
  await page.evaluate(() => { window.dings = 0; const real = playDing; playDing = () => { const on = real(); window.dings += on ? 1 : 0; return on; }; });
  game.loading(Date.now(), 'bigmap', 'PATH02');
  s = await until(page, x => !x.stops);
  check(!s.stops && !s.me, "the next raid clears the last one's path and position");
  game.started(Date.now());
  s = await until(page, x => x.reminder);
  b = await badge();
  check(/In raid/.test(b[0]) && b[1], `and are back for the next one (${b})`);
  // Most raids end with only the menu's line in the log; back into the same raid, it carries on.
  game.menu(Date.now());
  await page.waitForFunction(() => app.state.raid?.ended, { timeout: 8000 }).catch(() => {});
  b = await badge();
  check(!/In raid/.test(b[0]) && !b[1], `they go when he is back in the menu, with no "raid over" in the log (${b})`);
  game.loading(Date.now(), 'bigmap', 'PATH02').started(Date.now());
  s = await until(page, x => x.reminder);
  b = await badge();
  check(/In raid/.test(b[0]) && b[1], `and come back when he goes back into that raid (${b})`);
  const late = await page.evaluate(() => { const r = app.state.raid, was = r.liveAt; const at = over => { r.liveAt = Date.now() - r.minutes * 60e3 - over * 1000; renderHeader(); renderRaidPanel(); return $('#raid-badge').textContent; }; const out = [at(30), at(300)]; r.liveAt = was; renderHeader(); renderRaidPanel(); return out; });
  check(/time is up/.test(late[0]) && !/In raid/.test(late[1]), `a raid the log never ends goes from the page soon after its time is up (${late})`);
  await page.click('#shot-reminder-sound'); await wait(700);
  const set = await fetch(`${base}/api/settings`).then(r => r.json());
  check(s.reminder && set.shotReminderSound === false && set.shotReminder === true && await page.$eval('#settings-form [name=shotReminderSound]', e => !e.checked), 'the sound is turned off from the reminder itself');
  await page.click('#shot-reminder-close');
  check(!(await look(page)).reminder, 'the reminder closes');
  await wait(1100);
  await page.evaluate(() => { window.dings = 0; });
  game.loading(Date.now(), 'bigmap', 'PATH03').started(Date.now());
  s = await until(page, x => x.reminder);
  check(s.reminder && !s.dings, 'the next raid reminds without the sound');
  await post('/api/settings', { shotReminder: false });
  await wait(1100);
  game.loading(Date.now(), 'bigmap', 'PATH04').started(Date.now());
  await page.waitForFunction(() => app.state.raid?.raidId === 'PATH04' && app.state.raid.live, { timeout: 8000 }).catch(() => {});
  await wait(500);
  check(!(await look(page)).reminder, 'with the reminder off, nothing shows');
  await post('/api/settings', { shotReminder: true, shotReminderSound: true });

  // ---- the app opened in the middle of a raid, on three maps, one of them turned
  const phone = await open(390, 844);
  for (const [n, name] of Object.keys(WAYS).entries()) {
    const now = Date.now(), pts = await way(name), g = new FakeGame(path.join(root, name)).launch(now - 15 * MIN);
    g.loading(now - 14 * MIN, WAYS[name].id, `MID00${n}`).started(now - 13 * MIN);
    // Customs from the start; on the others the first screenshot comes four minutes in.
    const from = name === 'customs' ? 12 / 60 : 4;
    pts.forEach((p, i) => g.shot(now - 13 * MIN + (from + i * 0.75) * MIN, p, i ? yaw(pts[i - 1], p) : 0));
    await point(name, g);
    s = await until(page, x => x.map === name && x.stops, 15000);
    const label = name === 'customs' ? 'Spawn' : 'First screenshot, 4 min in';
    check(s.map === name && s.stops === pts.length && s.first === label && !s.reminder, `${name}, opened mid-raid: ${s.stops} of ${pts.length} stops, "${s.first}", floors ${s.tags.join(' ')}`);
    check(s.tags.length >= 2, `${name}: the changes of floor are marked`);
    // Every stop is drawn where the map puts its place, turned maps too.
    const off = await page.evaluate(() => Math.max(...mapView.path.dots.map(({ m, p }) => { const e = m.getElement().getBoundingClientRect(), r = mapView.map.getContainer().getBoundingClientRect(), q = mapView.map.latLngToContainerPoint(pos(p)); return Math.hypot(e.x + e.width / 2 - r.x - q.x, e.y + e.height / 2 - r.y - q.y); })));
    check(off < 2, `${name}: stops sit on their places (off by ${off.toFixed(1)} px)`);
    // The arrow looks the way he walked last (each made-up shot looks along its own leg).
    const turn = await page.evaluate(() => { const [a, b] = mapView.path.dots.slice(-2).map(d => mapView.map.latLngToContainerPoint(pos(d.p))); const deg = Number(/rotate\(([-\d.]+)deg/.exec(document.querySelector('#map .me svg').style.transform)[1]); return Math.abs(((deg - Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI) % 360 + 540) % 360 - 180); });
    check(turn < 3, `${name}: his arrow points along the last leg (off by ${turn.toFixed(1)} degrees)`);
    const fit = p => p.evaluate(() => { mapView.map.closePopup(); mapView.map.fitBounds(L.latLngBounds(mapView.path.dots.map(d => pos(d.p))).pad(0.15), { animate: false }); });
    await wait(2500); await fit(page); await wait(1500); await shot(page, `${name}-way`);
    if (name === 'customs') { await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds([[120, 160], [195, 250]]), { animate: false })); await wait(1200); await shot(page, 'customs-dorms'); }
    if (name === 'the-lab') { await page.evaluate(() => { const b = mapView.buildings.find(x => x.whole); setBuildingFloor(b.key, b.order.find(f => /second|2nd/i.test(floorName(metaFor(app.viewMap), f, b)))); }); await wait(600); await shot(page, 'the-lab-2f'); }
    await until(phone, x => x.map === name && x.stops, 15000);
    await wait(1500); await fit(phone); await wait(1200); await shot(phone, `${name}-phone`);
  }
  await phone.click('#map-options'); await wait(300);
  await phone.evaluate(() => $('#layer-path').scrollIntoView({ block: 'center' })); await wait(200);
  const row = await phone.evaluate(() => { const r = $('#layer-path').closest('label').getBoundingClientRect(); return { left: r.left, right: r.right, h: r.height }; });
  check(row.left >= 0 && row.right <= 390 && row.h > 15, `the switch is in the phone's map options (${JSON.stringify(row)})`);
  await shot(phone, 'phone-options');
  await phone.click('#map-options');
  const g = new FakeGame(path.join(root, 'phone')).launch(); g.loading(Date.now(), 'bigmap', 'PHONE1').started(Date.now());
  await point('phone', g);
  await until(phone, x => x.reminder);
  const box = await phone.evaluate(() => { const r = $('#shot-reminder').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) }; });
  check(box.h > 0 && box.left >= 0 && box.right <= 390, `the reminder fits a phone (${JSON.stringify(box)})`);
  await wait(500); await shot(phone, 'reminder-phone');
  await post('/api/settings', { logsPath: '', screenshotsPath: '' });
  await browser.close();
  fs.rmSync(root, { recursive: true, force: true });
  console.log(bad.length ? `FAILED ${bad.length}: ${bad.join(' | ')}` : 'raid path: all good');
  process.stdout.write('', () => process.exit(bad.length ? 1 : 0));
})().catch(e => { console.error(e); process.exit(1); });
