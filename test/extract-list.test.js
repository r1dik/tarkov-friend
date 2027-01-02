'use strict';
// Reading the raid's extract list: a real picture of it through the app's own text reader, and the matching.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { readPng } = require('./helpers/png');
const { makeReader } = require('./helpers/ocr');
const X = require('../public/extractlist.js');

// The list as the game (1.4) drew it on a 3440x1440 screen, cut out of the user's picture.
const list = readPng(path.join(__dirname, 'fixtures', 'extract-list.png'));
const WANT = ['exit 1 Railroad to Port none', 'exit 2 Railroad to Tarkov none', 'exit 3 Administration Gate none', 'exit 4 Boiler Room Basement (Co-op) unknown',
  'transit 1 Transit to Reserve none', 'transit 2 Transit to Factory none', 'transit 3 Transit to Interchange none', 'transit 4 Transit to Shoreline none'];
const said = r => r.rows.map(x => `${x.kind} ${x.number} ${x.name} ${x.state}`);
const each = (p, fn) => { const data = new Uint8ClampedArray(p.data); for (let i = 0; i < data.length; i += 4) { const n = i / 4, v = fn(data[i], data[i + 1], data[i + 2], n % p.width, Math.floor(n / p.width)); data[i] = v[0]; data[i + 1] = v[1]; data[i + 2] = v[2]; } return { ...p, data }; };
function scaled(p, s) {
  const width = Math.round(p.width * s), height = Math.round(p.height * s), data = new Uint8ClampedArray(width * height * 4);
  const n = Math.max(1, Math.round(1 / s * 2)); // samples a side, so a smaller picture is averaged, not skipped through
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 4; c++) {
    let sum = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sum += p.data[(Math.min(p.height - 1, Math.floor((y + (j + 0.5) / n) / s)) * p.width + Math.min(p.width - 1, Math.floor((x + (i + 0.5) / n) / s))) * 4 + c];
    data[(y * width + x) * 4 + c] = sum / (n * n);
  }
  return { data, width, height };
}

test('the real list is read whole: on a smaller and a larger screen, over a bright sky and half faded in', async () => {
  const reader = await makeReader();
  const read = async (ink, kind) => reader(ink, kind === 'time' ? { whitelist: '0123456789:?' } : {});
  const bar = X.findExtractBar(list);
  assert.deepEqual([bar.right - bar.left, bar.bottom - bar.top], [493, 60]);
  const sky = each(list, (r, g, b, x, y) => ((y > bar.bottom && (y - bar.bottom) % 62.6 < 2.6) || (y > bar.bottom && y < 560 && Math.max(r, g, b) < 60 && x < 10) ? [235, 240, 245]
    : y > bar.bottom && Math.max(r, g, b) < 60 ? [r + 28 + (x * 7 + y * 3) % 9, g + 30, b + 34] : [r, g, b]));
  for (const [name, p] of [['as it is', list], ['1080 tall', scaled(list, 0.75)], ['2160 tall', scaled(list, 1.5)], ['bright', sky], ['faded', each(list, (r, g, b) => [r * 0.6 + 36, g * 0.6 + 36, b * 0.6 + 36])]]) {
    const r = await X.readExtractPicture(p, read);
    assert.deepEqual(said(r), WANT, name);
    assert.equal(r.atExtract, false, name);
    assert.ok(r.rows.every(x => !x.red), `${name}: nothing is red`);
  }
});

test('a red row is told from the orange transits, whether its writing or its background is red', async () => {
  const reader = await makeReader(), bar = X.findExtractBar(list);
  const read = async (ink, kind) => reader(ink, kind === 'time' ? { whitelist: '0123456789:?' } : {});
  const on = n => (x, y) => y >= bar.bottom + 2.6 + (n - 1) * 62.6 && y < bar.bottom + n * 62.6;
  // No red row was at hand (Dec 27), so these are the real list with a row colored in: dark, plain and light reds.
  for (const c of [[125, 25, 25], [160, 45, 40], [205, 60, 50], [225, 95, 85]]) for (const n of [2, 4, 5]) {
    const p = each(list, (r, g, b, x, y) => { const l = Math.max(r, g, b); return on(n)(x, y) && x < bar.right && l > 24 ? c.map(v => 18 + (v - 18) * Math.min(1, (l - 18) / 180)) : [r, g, b]; });
    const got = await X.readExtractPicture(p, read);
    assert.deepEqual(got.rows.map(r => r.red), WANT.map((_, i) => i === n - 1), `${c} in row ${n}`);
    assert.deepEqual(said(got), WANT, `${c} in row ${n}`);
  }
  const back = await X.readExtractPicture(each(list, (r, g, b, x, y) => (on(3)(x, y) && Math.max(r, g, b) < 60 ? [95, 18, 18] : [r, g, b])), read);
  assert.deepEqual(back.rows.map(r => r.red), WANT.map((_, i) => i === 2));
  assert.deepEqual(said(back), WANT);
});

// The user's pictures of Dec 27: a PMC's list with two closed extracts, each with the game's reason on a second line, a
// red clock on a row that isn't closed, and a green label (he stood at that one). The second was taken 74 s earlier.
const RED = t => ['EXFIL01 UN Dorms V-Ex none red: Hostile to UN Force', 'EXFIL02 ZB-1013 none', 'EXFIL03 ZB-1011 unknown', 'EXFIL04 UN Checkpoint none red: Hostile to UN Force', 'EXFIL05 Trailer Park none',
  `EXFIL06 Railroad to Reserve ${t}`, 'EXFIL07 Railroad Passage (Flare) none', 'EXFIL08 Gate Near Medblock none', 'TRANSIT01 Transit to Reserve none', 'TRANSIT02 Transit to Factory none', 'TRANSIT03 Transit to Interchange none', 'TRANSIT04 Transit to Shoreline none'];
const full = r => r.rows.map(x => `${X.raidExtractLabel(x)} ${x.name} ${x.state}${x.time ? ` ${x.time}` : ''}${x.red ? ' red' : ''}${x.reason ? `: ${x.reason}` : ''}`);
// Every place these rows can be, and the ones easy to take them for.
const CUSTOMS = [...['UN Dorms V-Ex', 'ZB-1013', 'ZB-1011', 'ZB-1012', 'UN Checkpoint', 'Trailer Park', 'Railroad to Reserve', 'Railroad to Tarkov', 'Railroad to Port', 'Railroad Passage (Flare)', 'Gate Near Medblock'].map(n => ({ key: n, kind: 'exit', names: [n], faction: 'pmc' })),
  ...['Reserve', 'Factory', 'Interchange', 'Shoreline'].map(n => ({ key: n, kind: 'transit', names: [`Transit to ${n}`], faction: 'shared' }))];
const landed = r => full({ rows: X.matchExtractRows(r.rows, CUSTOMS).map(x => ({ ...x, name: x.place || `? ${x.name}` })) });
const png = f => readPng(path.join(__dirname, 'fixtures', f));

test('closed extracts have a second line with the reason: every row under them is still read', async () => {
  const reader = await makeReader();
  const read = async (ink, kind) => reader(ink, kind === 'time' ? { whitelist: '0123456789:?' } : {});
  const late = png('extract-list-red.png');
  assert.deepEqual(full(await X.readExtractPicture(png('extract-list-red-earlier.png'), read)), RED('unknown'));
  for (const [name, p] of [['as it is', late], ['1080 tall', scaled(late, 0.75)], ['2160 tall', scaled(late, 1.5)], ['faded', each(late, (r, g, b) => [r * 0.6 + 36, g * 0.6 + 36, b * 0.6 + 36])]]) assert.deepEqual(landed(await X.readExtractPicture(p, read)), RED('time 0:02:27'), name);
  // A closed one at the very end keeps its reason; the game under a list is no reason.
  const cut = n => ({ ...late, height: n, data: late.data.slice(0, late.width * n * 4) });
  assert.deepEqual(full(await X.readExtractPicture(cut(384), read)), RED('').slice(0, 4));
  assert.deepEqual(full(await X.readExtractPicture(cut(338), read)).at(-1), 'EXFIL04 UN Checkpoint none red', 'the picture ends before its reason');
});

test('a clock runs on, and is only said to open an extract when that fits the players\' word', () => {
  const at = 1e12, r = { kind: 'exit', state: 'time', time: '0:02:27', at }, needs = [{ short: '10 min in', opensAt: 10 }];
  assert.equal(X.clockOpens(r, needs, at - 456e3), 10, 'the user\'s picture: 7:36 into the raid');
  assert.equal(X.clockOpens(r, needs, at - 300e3), null, 'ends 7:27 in');
  assert.equal(X.clockOpens(r, [], at - 456e3), null);
  assert.equal(X.clockOpens(r, needs, null), null, 'the raid\'s start isn\'t known');
  assert.equal(X.clockOpens({ ...r, at: null }, needs, at - 456e3), null);
  assert.deepEqual([147e3, 5e3, 0, -9e3].map(ms => X.clockText(at + ms, null, at)), ['2:27', '0:05', '0:00', '0:00']);
  assert.deepEqual([147e3, 5e3, 0, -9e3].map(ms => X.clockText(at + ms, 10, at)), ['opens in 2:27', 'opens in 0:05', 'open now?', 'open now?']);
  assert.equal(X.clockText(at + 3725e3, null, at), '1:02:05');
});

test('a picture without the bar isn\'t taken for the list', () => {
  const green = (w, h, fn) => { const p = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; return each(p, (r, g, b, x, y) => fn(x, y)); };
  assert.equal(X.findExtractBar(green(400, 200, () => [20, 20, 20])), null);
  assert.equal(X.findExtractBar(green(400, 200, (x, y) => [60 + (x * 13 + y * 7) % 40, 120 + (x * 31) % 60, 40])), null, 'leaves');
  assert.equal(X.findExtractBar(green(400, 200, () => [94, 184, 114])), null, 'a whole green screen');
  assert.ok(X.findExtractBar(green(400, 200, (x, y) => (x >= 20 && x < 350 && y >= 4 && y < 44 ? [94, 184, 114] : [18, 19, 19]))));
});

test('rows: the reader\'s spellings of EXIT01 and TRANSIT01, and lines that are no row', () => {
  const p = t => { const r = X.parseExtractRow(t); return r && `${r.kind} ${r.number} ${r.name}`; };
  for (const t of ['EXIT@1 Railroad to Port', 'EXIT@®1 Railroad to Port', 'EXIT01 Railroad to Port', '| EXITO1 Railroad to Port', 'EX1T01. Railroad to Port', 'EXFIL01 Railroad to Port']) assert.equal(p(t), 'exit 1 Railroad to Port', t);
  assert.equal(p('TRANSIT®3 Transit to Interchange'), 'transit 3 Transit to Interchange');
  assert.equal(p('TRANSIT01Transit to Reserve'), 'transit 1 Transit to Reserve');
  assert.equal(p('EXIT12 ZB-1011'), 'exit 12 ZB-1011');
  assert.equal(p('EXFIL@2 78-1013'), 'exit 2 ZB-1013');
  assert.equal(p('EXFIL®S Trailer Park'), 'exit 5 Trailer Park');
  assert.equal(p('EXIT03 7th Street'), 'exit 3 7th Street');
  for (const t of ['', 'Exit to Railway', 'a | ~', 'Extraction in 7.5', 'TRANSIT']) assert.equal(p(t), null, t);
  assert.deepEqual(X.parseExtractTime('', 0), { state: 'none' });
  assert.deepEqual(X.parseExtractTime('??:??:??', 0.1), { state: 'unknown' });
  assert.deepEqual(X.parseExtractTime('0:04:31\n', 0.1), { state: 'time', time: '0:04:31' });
  assert.deepEqual(X.parseExtractTime(':', 0.1), { state: 'unread' });
});

const mark = (key, name, faction = 'pmc', kind = 'exit') => ({ key, kind, names: [].concat(name), faction });
const row = (name, kind = 'exit') => ({ kind, name, state: 'none' });
const placed = (names, marks) => X.matchExtractRows(names.map(n => (typeof n === 'string' ? row(n) : n)), marks).map(r => [r.place, r.keys.join('+')]);

test('names: a misread letter still finds its place; one that could be two places is left out', () => {
  const marks = [mark('g0', 'Gate 0'), mark('g3', 'Gate 3'), mark('zb11', 'ZB-1011'), mark('zb12', 'ZB-1012', 'shared'), mark('zb13', 'ZB-1013'), mark('boiler', 'Boiler Room Basement (Co-op)', 'shared'), mark('t', 'Transit to Reserve', 'shared', 'transit')];
  assert.deepEqual(placed(['Gate 3', 'Gate O', 'ZB-1O11', 'Boiler Roorn Basement [Co-op)'], marks), [['Gate 3', 'g3'], ['Gate 0', 'g0'], ['ZB-1011', 'zb11'], ['Boiler Room Basement (Co-op)', 'boiler']]);
  assert.deepEqual(placed(['Gates'], marks), [['Gate 3', 'g3']]);
  assert.deepEqual(placed(['Gate 8', 'ZB-101', 'Something New', ''], marks), [[null, ''], [null, ''], [null, ''], [null, '']]);
  assert.deepEqual(placed([row('Transit to Reserve', 'transit'), row('Transit to Reserve')], marks), [['Transit to Reserve', 't'], [null, '']], 'a transit never lands on an extract');
});

test('names: PMC and Scav places with one name go by the side the rest of the list is from', () => {
  const marks = [mark('p', 'Crossroads', 'pmc'), mark('s', 'Crossroads', 'scav'), mark('port', 'Railroad to Port', 'scav'), mark('rock', 'RUAF Roadblock', 'pmc'), mark('both', 'Dorms V-Ex', 'shared')];
  assert.deepEqual(placed(['Crossroads', 'Railroad to Port'], marks)[0], ['Crossroads', 's']);
  assert.deepEqual(placed(['Crossroads', 'RUAF Roadblock'], marks)[0], ['Crossroads', 'p']);
  assert.deepEqual(placed(['Crossroads', 'Dorms V-Ex'], marks)[0], ['Crossroads', 'p+s'], 'not known: both');
  const crossed = label => placed([{ ...row('Crossroads'), label }, { ...row('Dorms V-Ex'), label }], marks)[0];
  assert.deepEqual([crossed('EXFIL'), crossed('EXIT')], [['Crossroads', 'p'], ['Crossroads', 's']], 'the game\'s own label settles it');
  // One place under two names (season 2's passages) is no doubt.
  assert.deepEqual(placed(['Abandoned UN Post'], [mark('un', ['UN Roadblock North', 'Abandoned UN Post'])]), [['Abandoned UN Post', 'un']]);
});

test('what the app says about a row never says an extract is open', () => {
  for (const state of ['none', 'unknown', 'time', 'unread']) assert.doesNotMatch(X.raidExtractSays({ kind: 'exit', number: 4, state, time: '0:01:00' }).replace('not be open', ''), /\bopen\b/);
  assert.match(X.raidExtractSays({ kind: 'exit', label: 'EXFIL', number: 1, state: 'none', red: true, reason: 'Hostile to UN Force' }), /as EXFIL01\. The game had it in red .* It says: Hostile to UN Force\.$/);
  assert.match(X.raidExtractSays({ kind: 'exit', number: 4, state: 'unknown' }), /^On this raid's list as EXIT04\. The game shows \?\?:\?\?:\?\?/);
});
