'use strict';
// Clicks every floor button of the maps the app draws whole, once for each maps list the app can end up with
// (the user, Dec 23: "still broken icebreaker", a saved list from before tarkov.dev renamed Icebreaker's decks):
//   saved   an old saved list, and tarkov.dev can't be reached
//   old     tarkov.dev itself sends the old list
//   new     tarkov.dev sends the current list
//   none    nothing saved, and tarkov.dev can't be reached
// Needs no connection: the maps and quests are test data. Releases wait for this (build.yml).
// Usage: node test/pickers-lists.js [ignored] /path/to/chrome     LISTS=saved,old picks some.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const NEW = require('./fixtures/maps-meta-new.json');
const OLD = require('./fixtures/maps-meta.json');

const CASES = { saved: { save: OLD }, old: { send: OLD }, new: { send: NEW }, none: {} };
const chrome = process.argv[process.argv.length - 1];

// A mark on every Icebreaker deck, and a plain Labs.
const ice = NEW.find(g => g.normalizedName === 'icebreaker').maps[0];
const mid = ([a, b]) => (Math.max(a, 0) + Math.min(b, 45)) / 2;
const maps = [
  { id: 'ice', name: 'Icebreaker', normalizedName: 'icebreaker', nameId: 'Icebreaker', raidDuration: 40, players: '5-6', transits: [],
    extracts: [[ice.heightRange, 'ground'], ...ice.layers.map(l => [l.extents[0].height, l.name])].map(([h, n], i) => ({ id: `d${i}`, name: n, faction: 'pmc', position: { x: 0, y: mid(h), z: 0 } })) },
  { id: 'lab', name: 'The Lab', normalizedName: 'the-lab', nameId: 'laboratory', raidDuration: 35, players: '6-10', extracts: [], transits: [] },
  // Not in either list: the app's own entry and drawing carry it.
  { id: 'eol', name: 'End of the Line', normalizedName: 'end-of-the-line', nameId: 'eol', raidDuration: 40, players: '5-6', extracts: [], transits: [] },
];

async function run(name, { save, send }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tf-${name}-`));
  const cacheDir = path.join(dir, 'cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  // Under the name the app used up to v0.36.0, and under today's, so the fallback is tried too.
  if (save) for (const f of ['maps-meta', 'maps-meta2']) fs.writeFileSync(path.join(cacheDir, `${f}.json`), JSON.stringify({ data: save, fetchedAt: Date.now() }));
  const base = fx.makeFetch();
  const answer = d => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(d)), text: async () => JSON.stringify(d) });
  const fetchImpl = async (url, opts) => {
    if (url.includes('maps.json')) { if (send) return answer(send); throw new Error('no connection'); }
    if (url.includes('graphql') && /^query Maps/.test(JSON.parse(opts.body).query)) return answer({ data: { maps } });
    return base(url, opts);
  };
  const settings = new Settings(dir);
  const td = new TarkovDev({ cacheDir, fetchImpl, log: { warn() {} } });
  const server = createApp({ settings, progress: new Progress(dir), td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const env = { ...process.env, PICKER_MAPS: 'icebreaker,the-lab,end-of-the-line', PICKER_STYLES: 'svg', PICKER_SIZES: '1600x1000', PICKER_SHOTS: name === 'saved' ? process.env.PICKER_SHOTS || '' : '' };
  const p = spawn(process.execPath, [path.join(__dirname, 'browser-pickers.js'), `http://127.0.0.1:${server.address().port}`, chrome], { env });
  let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d; });
  const code = await new Promise(r => p.on('close', r));
  server.stopAll?.(); server.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`== maps list: ${name} -> ${code ? 'FAILED' : 'ok'}\n${out.trim()}`);
  return code;
}

(async () => {
  const names = (process.env.LISTS || Object.keys(CASES).join(',')).split(',');
  const codes = await Promise.all(names.map(n => run(n, CASES[n])));
  // Leave only once everything printed is out (the pictures are long).
  process.stdout.write('', () => process.exit(codes.some(Boolean) ? 1 : 0));
})().catch(e => { console.error(e); process.exit(1); });
