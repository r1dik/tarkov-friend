'use strict';
// Tarkov Friend: local server for the map, quests, flea market and log-based tracking.
// Open http://localhost:7270 on any screen.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Settings, VALID_MODES, PROFILE_DEFAULTS } = require('./lib/settings');
const stash = require('./lib/stash');
const bpdocs = require('./lib/bpdocs');
const { DocCount } = require('./lib/doccount');
const labyrinth = require('./lib/labyrinth');
const loot = require('./lib/loot');
const { Progress } = require('./lib/progress');
const { TarkovDev, apiMode } = require('./lib/tarkovdev');
const { analyzeItem, searchItems } = require('./lib/flea');
const { LogWatcher, ScreenshotWatcher, findLogsFolder, defaultScreenshotsFolder } = require('./lib/watchers');
const { scanLogHistory } = require('./lib/history');
const { missingPrerequisites, matchQuestNames } = require('./lib/quests');
const { Capturer, CaptureStore, WindowsHelper } = require('./lib/capture');
const { GameShotCleaner } = require('./lib/gameshots');
const hideoutLib = require('./lib/hideout');
const { neededList } = require('./lib/needed');
const allergy = require('./lib/allergies');
const { seasonOver } = require('./lib/seasons');
const { ammoTable } = require('./lib/ammo');
const { tradeTable } = require('./lib/trades');
const { gunView } = require('./lib/gunsmith');
const { circleView } = require('./lib/circle');
const { ONE_TIME } = require('./lib/circle-recipes');
const itemUsesLib = require('./lib/itemuses');
const { Updater } = require('./lib/updater');
const { PageTracker } = require('./lib/pages');
const { claimPort, HEADER } = require('./lib/instance');
const { logToFile, messageBox } = require('./lib/say');
const VERSION = require('./package.json').version;
const { buildLogReport } = require('./lib/logreport');
const { withNewQuests } = require('./lib/newquests');
const { previewLogCleanup, runLogCleanup } = require('./lib/logcleanup');
const { RaidTrail } = require('./lib/trail');
const { RaidExtracts } = require('./lib/raidextracts');
const { BringUp } = require('./lib/bringup');
const { RaidLevel } = require('./lib/raidlevel');
const crypto = require('crypto');

const PUBLIC = path.join(__dirname, 'public');
// Why a price didn't pop up by the mouse, as the Loot tab says it after "popup".
const POPUP_OVER = { moved: 'skipped, the mouse had moved on', away: 'skipped, another window was in front', closed: 'skipped, the inventory was closed' };
const IMAGE_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.bmp': 'image/bmp', '.webp': 'image/webp' };
const MIME = { '.gz': 'application/octet-stream', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

function makeCapturer(settings, log) {
  const store = new CaptureStore(path.join(settings.dir, 'temp-captures'));
  const helper = process.platform === 'win32' ? new WindowsHelper({ scriptDir: settings.dir, log }) : null;
  return new Capturer({ store, helper, log });
}

function createApp({ settings, progress, td, log = console, startWatchers = true, capturer = null, updater = null, openWindow = null, quit = null, pageTimes = {}, raidCheckMs = 30e3 } = {}) {
  capturer = capturer || makeCapturer(settings, log);
  updater = updater || new Updater({ current: VERSION, log });
  const state = {
    detectedMode: null, // what the game's log last said its mode is
    sessionMode: null, // the same, for the game session running now; null until that session says it
    modeOverride: null, // a mode picked by hand in the header, until the game reports a different one
    currentMap: null, // tarkov.dev normalizedName
    mapNameId: null,
    raid: null, // { raidId, startedAt, live, ended, over }: ended once he's out of it, over once he can't go back in
    position: null,
    logs: { status: 'off', folder: null, session: null },
    // What the app has read from the game's log this run, shown in Settings so a quest that didn't
    // fill in can be traced: chat notifications seen, quest updates and where the last one went.
    logActivity: { chats: 0, unreadable: 0, quests: 0, unknown: 0, mode: null, last: null },
    screenshots: { status: 'off', folder: null },
    recent: [],
    capture: { supported: capturer.supported, hotkey: capturer.hotkey, hotkeys: capturer.hotkeys, hover: capturer.hover, screen: settings.get('captureScreen') },
  };
  const clients = new Set();
  // The path of this raid's screenshots, or of the last raid until the next one starts.
  const trail = new RaidTrail(path.join(settings.dir, 'raid-path.json'));
  const docCount = new DocCount(settings.dir);
  const icons = new stash.IconCache(path.join(settings.dir, 'cache', 'icons'), (...a) => td.fetch(...a));
  const signatures = new stash.Signatures(path.join(settings.dir, 'cache', 'stash-signatures.json'));

  const effectiveMode = () => state.modeOverride
    || ((settings.get('followGameMode') && state.detectedMode) ? state.detectedMode : settings.get('gameMode'));
  // Quest changes from the game's log belong to the mode that session runs in, whatever is on screen.
  // Null when it can't be told: the game named a mode the app doesn't know, or the session hasn't said
  // its mode while a PvP season is running and the screen shows another character. Those are held.
  const logMode = () => {
    if (state.heldModeRaw) return null;
    if (state.sessionMode) return state.sessionMode;
    const shown = effectiveMode();
    return state.seasonRunning && shown !== 'pvp-season' ? null : shown;
  };

  // The extracts the game lists for the raid he's in, read off its own list on the screen.
  const raidExtracts = new RaidExtracts({ capturer, log, raidOn: () => inRaid(), enabled: () => settings.get('extractList'), changed: () => broadcast('state', publicState()) });
  // A screenshot in a raid brings the app up, with the map on him.
  const bringUp = new BringUp({ capturer, log, enabled: () => settings.get('shotBringsMap'), show: pos => broadcast('shot', { ...pos, zoom: settings.get('shotZoom') }), changed: () => broadcast('state', publicState()) });
  // His PMC level, read off the end-of-raid screens. pmcProfile: the PMC's profile number in this game session's log,
  // only held here to tell his Scav's raids apart.
  let pmcProfile = null;
  const raidLevel = new RaidLevel({
    dir: settings.dir, capturer, log, label: modeLabel, enabled: () => settings.get('raidLevel'),
    level: mode => settings.profile(mode).playerLevel ?? 1,
    save: (mode, level) => { settings.update({ profiles: { [mode]: { playerLevel: level } } }); broadcast('level', { mode, level }); },
    say: (text, kind) => note(text, kind), changed: () => broadcast('state', publicState()),
  });

  function broadcast(type, data) {
    const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(msg);
  }
  // "2026-12-14 21:00:05.123 -05:00" (the game's own format) -> ms, or null.
  function logTimeMs(t) {
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(?:\s*([+-]\d{2}:?\d{2}|Z))?/.exec(String(t || ''));
    if (!m) return null;
    const ms = Date.parse(`${m[1]}T${m[2]}${m[3] ? (m[3] === 'Z' ? 'Z' : m[3].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')) : ''}`);
    return Number.isFinite(ms) ? ms : null;
  }
  // Hideout levels this character still has to build, as the flat list the loot check reads. If the
  // station list can't load, every level counts (the older behaviour), so no need is dropped.
  async function hideoutStillNeeded(mode) {
    try {
      const st = await td.getHideoutStations(mode);
      return hideoutLib.levelsStillNeeded(st.data, progress.hideout(mode));
    } catch (err) {
      log.warn?.(`hideout stations: ${err.message}`);
      try { return (await td.getHideout(mode)).data; } catch { return null; }
    }
  }
  // itemId -> { count, uses: [{ station, level, count }] } for the flea results.
  async function hideoutKeep(mode) {
    try {
      const st = await td.getHideoutStations(mode);
      return new Map(hideoutLib.itemsToKeep(st.data, progress.hideout(mode)).map(k => [k.id, { count: k.count, uses: k.uses }]));
    } catch { return new Map(); }
  }
  // Loyalty levels by trader name (offers name the trader), and the quests this character has finished.
  function levelsByName(mode, traders) {
    const lv = progress.traders(mode);
    return Object.fromEntries((traders || []).filter(x => lv[x.id]).map(x => [x.name, lv[x.id]]));
  }
  const doneQuests = mode => new Set(Object.entries(progress.get(mode)).filter(([, s]) => s === 'done').map(([id]) => id));
  const takenQuests = mode => new Set(Object.entries(progress.get(mode)).filter(([, s]) => s === 'done' || s === 'active').map(([id]) => id));
  const documentsOver = () => seasonOver({ season: state.season, last: docCount.season(), playedAt: state.seasonPlayedAt });
  function publicState() {
    return { ...state, seasonOver: documentsOver(), mode: effectiveMode(), trail: trail.view(), extracts: raidExtracts.view(), raidLevel: raidLevel.view(), bringUp: bringUp.view(), shotZoom: settings.get('shotBringsMap') ? settings.get('shotZoom') : null, reminder: { on: settings.get('shotReminder'), sound: settings.get('shotReminderSound') } };
  }
  function note(text, kind = 'info') {
    const item = { text, kind, at: new Date().toISOString() };
    state.recent.unshift(item);
    state.recent.length = Math.min(state.recent.length, 30);
    broadcast('toast', item);
  }

  async function mapByNameId(nameId) {
    const { data: maps } = await td.getMaps(effectiveMode());
    const id = String(nameId).toLowerCase();
    return maps.find(m => (m.nameId || '').toLowerCase() === id) || null;
  }

  // tarkov.dev's quests, with season 2's new ones it doesn't have yet (lib/newquests.js). Once it lists one of those, what he
  // marked on ours goes over to it, and the game's log is read again for it: until then the app couldn't tell what it was.
  // seasonOn: the number of the PvP season running on that character, or null.
  const joined = new Map(); // by mode: the lists it was made from, so it's only made again when one changes
  async function seasonOn(mode) {
    const s = mode === 'pvp-season' ? (await td.getSeason().catch(() => null))?.data : null;
    return s?.start && toMs(s.start) <= Date.now() && !(toMs(s.end) && toMs(s.end) < Date.now()) ? s.number ?? null : null;
  }
  async function getTasks(mode, opts) {
    const [r, maps, now] = await Promise.all([td.getTasks(mode, opts), td.getMaps(mode).catch(() => null), seasonOn(mode)]);
    let j = joined.get(mode);
    if (!j || j.from !== r.data || j.maps !== maps?.data || j.season !== now) {
      j = { from: r.data, maps: maps?.data, season: now, ...withNewQuests(r.data, { maps: maps?.data || [], season: now }) };
      joined.set(mode, j);
      const fresh = progress.takeOver(mode, j.moved);
      if (fresh.length && startWatchers) setTimeout(() => importLogHistory({ only: mode, quests: new Set(fresh) }).catch(() => {}), 1000).unref?.();
    }
    return { ...r, data: j.tasks };
  }

  // Everything items are for on one character (the Item uses tab), kept until something it was made from changes.
  const usesMade = new Map();
  async function usesOf(mode) {
    const or = (p, what) => p.catch(err => { log.warn?.(`item uses, ${what}: ${err.message}`); return null; });
    const [items, tasks, stations, tr, maps, guns, season] = await Promise.all([td.getItems(mode), or(getTasks(mode), 'quests'), or(td.getHideoutStations(mode), 'hideout'), or(td.getTrades(mode), 'trades'), or(td.getMaps(mode), 'maps'), or(td.getGuns(mode), 'guns'), seasonOn(mode)]);
    const from = [items, tasks, stations, tr, maps, guns].map(x => x?.data), his = JSON.stringify([{ ...progress.load(mode), have: null }, settings.profile(mode), season]);
    const made = usesMade.get(mode);
    // How many he has changes with every click on a counter, and nothing worked out ahead depends on it.
    if (made && made.his === his && made.from.every((x, i) => x === from[i])) { made.world.d.have = progress.have(mode); return made; }
    const list = items.data.items, flea = items.data.flea, profile = settings.profile(mode), prog = progress.get(mode), built = progress.hideout(mode), done = doneQuests(mode), levels = levelsByName(mode, tr?.data?.traders);
    const rows = tr ? tradeTable({ crafts: tr.data.crafts, barters: tr.data.barters, items: list, flea, profile, built, traderLevels: progress.traders(mode), buyLevels: levels, done, taken: takenQuests(mode) }) : [];
    const world = itemUsesLib.makeWorld({ items: list, flea, profile, tasks: tasks?.data || [], progress: prog, have: progress.have(mode), stations: stations?.data || [], built, rows, ticked: progress.circle(mode), maps: maps?.data || [], season, guns: guns?.data || null,
      lockedTraders: loot.lockedTraders(tasks?.data || [], prog, progress.traders(mode)), levels, done, allergic: mode === allergy.MODE ? allergy.allergicIds(list, progress.allergies(mode)) : new Set() }, await hideoutStillNeeded(mode));
    const next = { from, his, world, missing: [!tasks && 'quests', !stations && 'the hideout', !tr && 'crafts and barters', !maps && 'doors and extracts', !guns && 'guns'].filter(Boolean), fetchedAt: items.fetchedAt };
    usesMade.set(mode, next);
    return next;
  }

  async function findTask(ev) {
    const { data: tasks } = await getTasks(logMode());
    return tasks.find(t => t.id === ev.taskId)
      || tasks.find(t => [t.startMessageId, t.successMessageId, t.failMessageId].includes(ev.taskId))
      || null;
  }

  // He's out of the raid, though the game hasn't said it's over.
  function leaveRaid(ms) {
    Object.assign(state.raid, { ended: true, live: false });
    trail.close(ms ?? Date.now());
    raidExtracts.raidLeft();
    raidLevel.raidOver(ms ?? Date.now());
  }

  async function onGameEvent(ev) {
    try {
      switch (ev.type) {
        case 'newSession':
          // The game was started again: a raid the last session never ended (a crash) is over, and this
          // session hasn't said its mode yet.
          state.raid = null; state.position = null; state.currentMap = null; state.mapNameId = null;
          state.sessionMode = null; state.heldModeRaw = null;
          trail.close(Date.now());
          raidExtracts.raidLeft();
          raidLevel.forget(); pmcProfile = null;
          break;
        case 'chat':
          state.logActivity.chats++;
          if (!ev.readable) state.logActivity.unreadable++;
          break;
        case 'sessionMode':
          state.logActivity.mode = ev.mode || `unknown (${ev.raw})`;
          state.logActivity.modeRaw = ev.raw;
          // A mode name the app doesn't know: hold quest updates rather than put them on the last mode.
          if (!ev.mode) {
            if (state.heldModeRaw !== ev.raw && !ev.replay) note(`The game says it's in "${ev.raw}" mode, which I don't know yet, so I'm holding its quest updates instead of putting them on a character.`, 'warn');
            state.heldModeRaw = ev.raw;
          } else state.heldModeRaw = null;
          state.sessionMode = ev.mode || null;
          if (ev.mode === 'pvp-season') state.seasonPlayedAt = Math.max(state.seasonPlayedAt || 0, logTimeMs(ev.at) ?? 0);
          if (ev.mode && ev.mode !== state.detectedMode) {
            const before = effectiveMode();
            state.detectedMode = ev.mode;
            // The game moved to another mode, so a hand pick from before no longer applies.
            if (!ev.replay && state.modeOverride && state.modeOverride !== ev.mode) state.modeOverride = null;
            if (!ev.replay) note(effectiveMode() !== before ? `Switched to your ${modeLabel(ev.mode)} character` : `Game mode: ${modeLabel(ev.mode)}`);
          }
          break;
        case 'raidStart': {
          const map = await mapByNameId(ev.mapNameId).catch(() => null);
          state.mapNameId = ev.mapNameId;
          state.currentMap = map ? map.normalizedName : null;
          state.raid = { raidId: ev.raidId, startedAt: ev.at, live: false, ended: false, online: ev.online, minutes: map?.raidDuration ?? null };
          const scav = ev.profileId && pmcProfile ? ev.profileId !== pmcProfile : null;
          // Back in the same raid (a crash, a lost connection, or this app was restarted): the path carries on.
          const back = trail.start({ raidId: ev.raidId, startedAt: ev.at, startMs: logTimeMs(ev.at) ?? Date.now(), mapNameId: ev.mapNameId, map: state.currentMap, minutes: map?.raidDuration, scav });
          state.position = back ? trail.position() : null;
          raidExtracts.raidStarts(back);
          if (!ev.replay) bringUp.warm();
          raidLevel.raidStarts({ key: ev.raidId || ev.at, mode: logMode(), scav });
          if (!ev.replay) note(`${back ? 'Going back into' : 'Loading into'} ${map ? map.name : ev.mapNameId}`);
          break;
        }
        case 'raidLive':
          // The raid clock starts when the game says the raid has started. Read live, that's now; read
          // from an old log, it's the time on the line.
          if (state.raid && !state.raid.ended) { state.raid.live = true; state.raid.liveAt = trail.live((ev.replay && logTimeMs(ev.at)) || Date.now()); raidLevel.raidLive(); }
          break;
        case 'matchCancelled':
          if (state.raid && !state.raid.live && !state.raid.ended) state.raid = null; // the last raid's place on the map stays
          break;
        case 'inMenu':
          if (ev.profileId) pmcProfile = ev.profileId;
          // Out of the raid: often the only sign of it, as the game leaves out its "match over" line in many
          // raids. Pictures taken from here on (the hideout, the menu) aren't part of the raid. After a crash or a
          // lost connection he may go back in, and then the raid's own start line brings it all back.
          if (state.raid?.live) leaveRaid(logTimeMs(ev.at));
          break;
        case 'raidEnd':
          trail.close(logTimeMs(ev.at) ?? Date.now(), { over: true, raidId: ev.raidId });
          // The end of an earlier raid, come late, isn't the end of the one he's in now.
          if (ev.raidId && state.raid?.raidId && ev.raidId !== state.raid.raidId) break;
          if (state.raid) Object.assign(state.raid, { ended: true, over: true, live: false });
          raidExtracts.raidOver();
          raidLevel.raidOver(logTimeMs(ev.at) ?? Date.now());
          if (!ev.replay) note('Raid over');
          break;
        case 'task': {
          const task = await findTask(ev).catch(() => null);
          const status = { started: 'active', finished: 'done', failed: 'failed' }[ev.status];
          const mode = logMode();
          state.logActivity.quests++;
          if (!mode) { state.logActivity.held = (state.logActivity.held || 0) + 1; break; }
          if (mode === 'pvp-season') await startNewSeasonIfDue().catch(() => null);
          // Reading back a session from before this character was started fresh must not bring its quests back.
          if (ev.replay && (logTimeMs(ev.at) ?? Infinity) < Math.max(toMs(progress.resetAt(mode)), toMs(progress.logsFrom(mode)))) break;
          if (!task) {
            state.logActivity.unknown++;
            const ids = state.logActivity.unknownIds || (state.logActivity.unknownIds = []);
            // Season 2's new quests are in the list by hand, so he can mark it himself.
            if (!ids.includes(ev.taskId) && !ev.replay) {
              const { data: all } = await getTasks(mode).catch(() => ({ data: [] }));
              const from = all.find(t => t.trader?.id === ev.trader)?.trader.name;
              if (all.some(t => t.byHand && (!from || t.trader.name === from))) note(`${from ? `A quest from ${from}` : 'A quest'} was ${{ active: 'started', done: 'finished', failed: 'failed' }[status]}, and tarkov.dev doesn't have it yet. If it's one of season 2's, mark it on the Quests tab.`, 'warn');
            }
            if (!ids.includes(ev.taskId) && ids.length < 5) ids.push(ev.taskId);
          }
          state.logActivity.last = { at: ev.at, status, mode, name: task ? task.name : null };
          if (!task) break;
          const changed = progress.applyLogEvent(mode, task.id, status);
          let earlier = [];
          if (status === 'active' || status === 'done') {
            const { data: tasks } = await getTasks(mode).catch(() => ({ data: [] }));
            earlier = prereqsFromLogs(mode, tasks, new Map([[task.id, progress.get(mode)[task.id] || status]]), { ...progress.get(mode) });
            if (earlier.length) progress.setMany(mode, earlier, 'game-log');
          }
          if (changed || earlier.length) {
            broadcast('progress', { mode, tasks: progress.get(mode) });
            const also = earlier.length ? ` (and ${earlier.length} earlier quest${earlier.length === 1 ? '' : 's'} it needs)` : '';
            if (!ev.replay && changed) note(`${{ active: 'Quest started', done: 'Quest completed', failed: 'Quest failed' }[status]}: ${task.name}${also}`, status === 'failed' ? 'warn' : 'good');
            else if (!ev.replay) note(`Filled in ${earlier.length} earlier quest${earlier.length === 1 ? '' : 's'} that ${task.name} needs`, 'good');
          }
          break;
        }
        case 'fleaSold':
          if (!ev.replay) note(`Flea sale${ev.buyer ? ` to ${ev.buyer}` : ''}`, 'good');
          break;
      }
      if (!trail.replaying) { raidExtracts.update(); raidLevel.update(); } // while old logs are read, raids that are long over go by
      broadcast('state', publicState());
    } catch (err) {
      log.warn?.(`event ${ev.type} failed: ${err.message}`);
    }
  }

  // Reads every log folder the game kept and brings in quest starts, completions and failures,
  // per game mode. Events from before a new-season reset (or before the season began) are skipped.
  // remap: { fromMode: toMode } puts what the game logged under one mode on another character, for when
  // the game's name for its mode doesn't match the character he plays.
  // Dec 18 2026: the PvP season had ended and the user asked to clear what its old logs put on the
  // season character. Done once per install: quests that only the logs set come off, and logs
  // from before now are ignored there, unless a season that began after that date is running.
  function toMsEarly(v) { return typeof v === 'number' ? v : Date.parse(v || '') || 0; }
  const SEASON_CLEAR_AFTER = Date.parse('2026-12-18T00:00:00Z');
  // Is a PvP season running now, by tarkov.dev's season dates? Unknown counts as no.
  async function seasonRunning() {
    const s = (await td.getSeason().catch(() => null))?.data;
    const start = toMsEarly(s?.start), end = toMsEarly(s?.end);
    return !!start && start <= Date.now() && (!end || end > Date.now());
  }
  // A new PvP season is a new character: the last season's progress and level are kept in a file of
  // their own and the season character starts empty. Never touches regular PvP or PvE.
  async function startNewSeasonIfDue() {
    const s = (await td.getSeason().catch(() => null))?.data;
    state.seasonRunning = await seasonRunning();
    // For the Documents tab, which goes when the season does.
    const wasOver = documentsOver();
    state.season = s || null;
    if (s?.id && toMs(s.start) && toMs(s.start) <= Date.now()) docCount.setSeason(s.id, toMs(s.end) || null);
    if (documentsOver() !== wasOver || !state.seasonChecked) { state.seasonChecked = true; broadcast('state', publicState()); }
    if (!s) return null;
    const r = progress.startSeasonIfNew('pvp-season', s, { profile: settings.profile('pvp-season') });
    if (r.started) {
      settings.update({ profiles: { 'pvp-season': { ...PROFILE_DEFAULTS } } });
      raidLevel.typed('pvp-season', { fresh: true });
      broadcast('progress', { mode: 'pvp-season', tasks: progress.get('pvp-season') });
      broadcast('hideout', { mode: 'pvp-season', built: progress.hideout('pvp-season') });
      broadcast('allergies', {});
      // What the game has logged since the season began, for a season that was already going.
      if (startWatchers) setTimeout(() => importLogHistory({ only: 'pvp-season' }).catch(() => {}), 1000).unref?.();
      note(`A new PvP season has started, so your PvP season character starts fresh${r.archived ? '. Last season\'s progress is kept' : ''}.`, 'good');
    }
    return r;
  }
  const toMs = toMsEarly;
  function clearOldSeason() {
    if (progress.logsFrom('pvp-season')) return Promise.resolve();
    return (clearOldSeason.running ||= (async () => {
      const season = await td.getSeason().catch(() => null);
      const start = toMs(season?.data?.start);
      const since = start > SEASON_CLEAR_AFTER && start <= Date.now() ? new Date(start).toISOString() : new Date().toISOString();
      const removed = progress.clearFromLogs('pvp-season', since);
      if (removed) broadcast('progress', { mode: 'pvp-season', tasks: progress.get('pvp-season') });
    })().catch(err => log.warn?.(`season clear: ${err.message}`)));
  }

  // Earlier quests a quest from the logs needs: the ones not set yet, or set only by the logs, are
  // filled in. One he set himself (by hand or from a picture) and any failed one are left as they are.
  // statuses: Map taskId -> 'active' | 'done' | 'failed'. prog is changed in place. Returns changes.
  function prereqsFromLogs(mode, tasks, statuses, prog) {
    const out = new Map();
    for (const [taskId, status] of statuses) {
      if (status !== 'active' && status !== 'done') continue;
      for (const p of missingPrerequisites(tasks, taskId, prog)) {
        const cur = prog[p.id];
        if (cur === 'failed' || statuses.get(p.id) === 'failed') continue;
        if (cur && !['log-history', 'game-log', null].includes(progress.lastSource(mode, p.id))) continue;
        if (cur === 'done' || (p.status === 'active' && cur === 'active')) continue;
        if (out.get(p.id) === 'done') continue;
        out.set(p.id, p.status);
        prog[p.id] = p.status;
      }
    }
    return [...out].map(([taskId, status]) => ({ taskId, status }));
  }

  let logCleanupOffer = null;
  function watchedSession() {
    const s = state.logs?.session;
    return [typeof s === 'string' ? s : s?.name].filter(Boolean);
  }

  async function importLogHistory({ remap = {}, only = null, quests = null } = {}) {
    await startNewSeasonIfDue();
    await clearOldSeason();
    const folder = state.logs.folder || await findLogsFolder(settings.get('logsPath'));
    if (!folder) return { found: false };
    const { folders, events, chats, unreadable, rawModes } = scanLogHistory(folder);
    const byMode = new Map();
    let unknownMode = 0;
    // A game session whose log never says its mode goes to the character on screen, except while a
    // PvP season is running and the screen shows regular PvP or PvE: then it can't be told apart
    // from a season session, so it's held. A mode name the app doesn't know is always held.
    const shown = effectiveMode();
    const running = await seasonRunning();
    const held = { unnamed: 0, unknownNames: {} };
    for (const ev of events) {
      if (!ev.mode && ev.unknownRaw) { held.unknownNames[ev.unknownRaw] = (held.unknownNames[ev.unknownRaw] || 0) + 1; continue; }
      if (!ev.mode && running && shown !== 'pvp-season' && !remap[shown]) { held.unnamed++; continue; }
      if (!ev.mode) unknownMode++;
      const m = remap[ev.mode || shown] || ev.mode || shown;
      if (!byMode.has(m)) byMode.set(m, []);
      byMode.get(m).push(ev);
    }
    const modes = {};
    for (const [mode, evs] of byMode) {
      if (only && mode !== only) continue;
      const { data: tasks } = await getTasks(mode);
      const byKey = new Map();
      for (const t of tasks) for (const k of [t.id, t.startMessageId, t.successMessageId, t.failMessageId]) if (k) byKey.set(k, t);
      let cutoff = Math.max(toMs(progress.resetAt(mode)), toMs(progress.logsFrom(mode)));
      let seasonOver = false;
      if (mode === 'pvp-season') {
        const season = await td.getSeason().catch(() => null);
        if (season?.data?.start) cutoff = Math.max(cutoff, toMs(season.data.start));
        // A season that has ended: nothing logged before its end belongs to the next one.
        const end = toMs(season?.data?.end);
        if (end && end < Date.now()) { cutoff = Math.max(cutoff, end); seasonOver = true; }
      }
      const final = new Map();
      let skipped = 0, unmatched = 0;
      const unknownIds = new Set();
      for (const ev of evs) {
        if (ev.t && ev.t < cutoff) { skipped++; continue; }
        const task = byKey.get(ev.taskId);
        if (!task) { unmatched++; unknownIds.add(ev.taskId); continue; }
        if (quests && !quests.has(task.id)) continue; // only these are asked for
        const status = { started: 'active', finished: 'done', failed: 'failed' }[ev.status];
        if (status === 'active' && final.get(task.id) === 'done') continue;
        final.set(task.id, status);
      }
      const current = progress.get(mode);
      const changes = [];
      for (const [taskId, status] of final) {
        if (current[taskId] === status) continue;
        if (status === 'active' && current[taskId] === 'done') continue;
        changes.push({ taskId, status });
      }
      const prog = { ...current };
      for (const c of changes) prog[c.taskId] = c.status;
      const earlier = prereqsFromLogs(mode, tasks, final, prog);
      progress.setMany(mode, changes.filter(c => !earlier.some(e => e.taskId === c.taskId)).concat(earlier), 'log-history');
      const count = s => changes.filter(c => c.status === s && !earlier.some(e => e.taskId === c.taskId)).length;
      // Quest IDs this mode's list doesn't have: does another mode's list know them?
      const knownElsewhere = {};
      if (unknownIds.size) {
        for (const other of VALID_MODES) {
          if (other === mode) continue;
          const { data: ot } = await getTasks(other).catch(() => ({ data: [] }));
          const keys = new Set(ot.flatMap(t => [t.id, t.startMessageId, t.successMessageId, t.failMessageId]).filter(Boolean));
          const n = [...unknownIds].filter(id => keys.has(id)).length;
          if (n) knownElsewhere[other] = n;
        }
      }
      modes[mode] = { events: evs.length, changed: changes.length + earlier.filter(e => !changes.some(c => c.taskId === e.taskId)).length, active: count('active'), done: count('done'), failed: count('failed'), skippedOld: skipped, unmatched, unknownIds: unknownIds.size, knownElsewhere, already: final.size - changes.length, seasonOver, earlier: earlier.length };
      if (changes.length || earlier.length) broadcast('progress', { mode, tasks: progress.get(mode) });
    }
    return { found: true, folder, folders, events: events.length, chats, unreadable, unknownMode, held, seasonRunning: running, shownMode: shown, modes, rawModes, oldSeasonCleared: progress.load('pvp-season').clearedFromLogs || null };
  }

  function screenshotsFolder() { return settings.get('screenshotsPath') || defaultScreenshotsFolder(); }

  // Sets a quest and, if asked, the earlier quests it needs.
  async function setWithPrereqs(mode, items, withPrereqs) {
    let changes = items.map(i => ({ taskId: String(i.taskId), status: i.status ?? null }));
    let prereqsMarked = 0;
    if (withPrereqs) {
      const { data: tasks } = await getTasks(mode);
      const prog = { ...progress.get(mode) };
      for (const c of changes) prog[c.taskId] = c.status;
      const extra = new Map();
      for (const c of changes) {
        if (c.status !== 'active' && c.status !== 'done') continue;
        for (const p of missingPrerequisites(tasks, c.taskId, prog)) {
          if (changes.some(x => x.taskId === p.id)) continue;
          if (extra.get(p.id) !== 'done') extra.set(p.id, p.status);
        }
      }
      prereqsMarked = extra.size;
      changes = changes.concat([...extra].map(([taskId, status]) => ({ taskId, status })));
    }
    const tasks = progress.setMany(mode, changes, 'manual');
    broadcast('progress', { mode, tasks });
    return { mode, tasks, prereqsMarked };
  }

  const SHOT_WAIT_MS = 3000;
  // A new screenshot: his position, and one more point of this raid's path if it was taken in the raid.
  function onShot(pos) {
    const inPath = trail.add(pos, Date.parse(pos.at));
    if (inPath) state.position = trail.position();
    // Once he's out of the raid, a picture is of the hideout, so it isn't a place on this map.
    else if (!state.raid?.ended) state.position = { ...pos, map: state.currentMap };
    broadcast('state', publicState());
    if (inPath || couldBeRaid()) bringUp.shot(pos.file, state.position);
  }
  // Is a picture that's in no raid's path still worth showing? Not one from the hideout or the menu. With no log to go
  // by, there's no telling, and the picture was taken for a reason.
  const couldBeRaid = () => (state.raid ? !state.raid.ended : state.logs?.status !== 'watching');
  // The app was opened in the middle of a raid: the screenshots of it that were taken before that.
  function catchUpShots() {
    trail.endReplay();
    endByClock();
    raidExtracts.update();
    raidLevel.update();
    if (!state.raid || state.raid.over) return;
    let found = false;
    for (const s of shotWatcher?.all() || []) if (trail.add(s, s.at)) found = true;
    if (found) state.position = trail.position();
    broadcast('state', publicState());
  }

  let logWatcher, shotWatcher;
  // The game's screenshots taken while the app runs are deleted when it closes; any left from a run
  // that was killed go now.
  const shotCleaner = new GameShotCleaner(path.join(settings.dir, 'game-screenshots-to-delete.json'));
  if (settings.get('deleteGameShots')) shotCleaner.clean(); else shotCleaner.forget();
  let eventQueue = Promise.resolve();
  function startTracking() {
    logWatcher?.stop(); shotWatcher?.stop();
    eventQueue = eventQueue.then(() => trail.beginReplay());
    logWatcher = new LogWatcher({ logsPath: settings.get('logsPath') });
    logWatcher.on('status', s => { state.logs = s; broadcast('state', publicState()); });
    // One event at a time, in order: a raid start must finish before the raid goes live.
    logWatcher.on('event', ev => { eventQueue = eventQueue.then(() => onGameEvent(ev)); });
    logWatcher.on('session', () => { eventQueue = eventQueue.then(() => onGameEvent({ type: 'newSession', replay: true })); });
    logWatcher.on('caughtUp', () => { eventQueue = eventQueue.then(catchUpShots).catch(err => log.warn?.(`raid path: ${err.message}`)); });
    logWatcher.on('error', err => log.warn?.(`log watcher: ${err.message}`));
    logWatcher.start();

    shotWatcher = new ScreenshotWatcher({ folder: settings.get('screenshotsPath') });
    shotWatcher.on('status', s => { state.screenshots = s; broadcast('state', publicState()); });
    shotWatcher.on('position', pos => {
      if (settings.get('deleteGameShots')) shotCleaner.add(shotWatcher.folder, pos.file);
      // After any log events read before it, so a raid that just started has its path ready. If those are held up
      // (a raid start waits for the maps list, and tarkov.dev can be slow), his position shows without waiting.
      const late = setTimeout(() => { if (!state.raid?.ended) { state.position = { ...pos, map: state.currentMap }; broadcast('state', publicState()); if (couldBeRaid()) bringUp.shot(pos.file, state.position); } }, SHOT_WAIT_MS);
      eventQueue = eventQueue.then(() => { clearTimeout(late); onShot(pos); }).catch(err => log.warn?.(`screenshot: ${err.message}`));
    });
    shotWatcher.start();
  }
  if (startWatchers) {
    startTracking();
    startNewSeasonIfDue().catch(() => {}).then(() => clearOldSeason());
    // The app may be left running across the start of a season.
    const seasonTimer = setInterval(() => startNewSeasonIfDue().catch(() => {}), 60 * 60 * 1000);
    seasonTimer.unref?.();
  }

  // A raid the log never ended (a crash) ends by its own clock.
  function endByClock() {
    if (trail.replaying || !state.raid || state.raid.ended || inRaid()) return;
    leaveRaid();
    broadcast('state', publicState());
  }
  const extractTimer = setInterval(() => { endByClock(); raidExtracts.update(); raidLevel.update(); }, raidCheckMs);
  extractTimer.unref?.();

  // --- the app's own screenshots for reading the quest list ---------------
  capturer.on('captured', item => broadcast('capture', item));
  capturer.on('failed', err => note(`A hotkey couldn't take a picture: ${err.message}`, 'warn'));
  async function configureCapture() {
    const hotkey = await capturer.configure({
      captureHotkey: settings.get('captureHotkey'), captureScreen: settings.get('captureScreen'),
      lootCheckHotkey: settings.get('lootCheckHotkey'), lootScanHotkey: settings.get('lootScanHotkey'),
    });
    const hover = await capturer.configureHover(settings.get('lootHover') ? settings.get('lootHoverMs') : 0);
    state.capture = { supported: capturer.supported, hotkey, hotkeys: capturer.hotkeys, hover, screen: settings.get('captureScreen') };
    broadcast('state', publicState());
    return hotkey;
  }
  if (settings.get('captureHotkey') || settings.get('lootCheckHotkey') || settings.get('lootScanHotkey') || settings.get('lootHover')) configureCapture().catch(err => log.warn?.(`hotkey: ${err.message}`));

  // --- updates ------------------------------------------------------------
  // A raid can't run past its own clock, so one the log never ended (the game crashed or was closed) stops
  // counting a while after it.
  const inRaid = () => {
    const r = state.raid;
    if (!r || r.ended) return false;
    const from = r.liveAt || logTimeMs(r.startedAt);
    return !from || Date.now() < from + ((r.minutes || 60) + 15) * 60e3;
  };
  // Which pages are open, and ending the app once its window is closed (only when quit is given: started
  // with --no-open, the app stays until it's stopped).
  const pages = new PageTracker({ inRaid, quit, log, times: pageTimes, windowOpen: async () => (capturer.helper?.appWindow ? capturer.helper.appWindow() : null) });
  if (quit) pages.start();
  // Only this PC, by its own name, with a header another website can't send.
  const isLocal = req => /^(::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress || '');
  const fromApp = req => isLocal(req) && !!req.headers[HEADER] && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
  const pageOf = url => { const id = url.searchParams.get('page'); return /^[0-9a-f]{24}$/.test(id || '') ? id : null; };

  updater.on('state', u => broadcast('update', u));
  function installUpdate() {
    return updater.install({
      keepWindow: clients.size > 0 || pages.anyLocal(),
      closeServer: () => new Promise(resolve => {
        server.stopAll();
        server.close(() => resolve());
        server.closeAllConnections?.();
        setTimeout(resolve, 2000);
      }),
    });
  }
  function maybeAutoInstall() {
    const u = updater.get();
    if (!settings.get('autoUpdate') || !u.available || !u.canInstall || u.status !== 'idle' || inRaid()) return;
    note(`Installing Tarkov Friend ${u.latest}. The app restarts in a moment.`);
    installUpdate().catch(err => log.warn?.(`update: ${err.message}`));
  }
  updater.on('available', () => maybeAutoInstall());
  // A ready update waits for the raid to end.
  const autoTimer = setInterval(maybeAutoInstall, 60e3);
  autoTimer.unref?.();
  if (startWatchers) updater.start();

  // --- HTTP -------------------------------------------------------------
  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname;
    const modeParam = url.searchParams.get('mode') || effectiveMode();

    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: state\ndata: ${JSON.stringify(publicState())}\n\nevent: version\ndata: ${JSON.stringify(VERSION)}\n\n`);
      clients.add(res);
      const gone = pages.connected(pageOf(url), { local: isLocal(req), app: url.searchParams.get('own') === '1' });
      const ping = setInterval(() => res.write(': ping\n\n'), 25e3);
      req.on('close', () => { clients.delete(res); clearInterval(ping); gone(); });
      return;
    }
    if ((p === '/api/page/open' || p === '/api/page/close') && req.method === 'POST') {
      const id = pageOf(url);
      if (!id) return json(res, { error: 'page id required' }, 400);
      if (p === '/api/page/open') pages.opened(id, { local: isLocal(req), app: url.searchParams.get('own') === '1' }); else pages.closed(id);
      return json(res, { ok: true });
    }
    if (p === '/api/pages') return json(res, { pages: pages.list(), endsWithWindow: !!quit });
    // From a second start of the app: show the window, or make room for a newer version.
    if ((p === '/api/window' || p === '/api/quit') && req.method === 'POST') {
      if (!fromApp(req)) return json(res, { error: 'not allowed' }, 403);
      const act = p === '/api/window' ? openWindow : quit;
      if (!act || pages.done || ['installing'].includes(updater.get().status)) return json(res, { error: 'not now' }, 409);
      json(res, { ok: true, version: VERSION });
      if (p === '/api/window') { pages.expect(); act(); } else { pages.stop(); act(); }
      return;
    }
    if (p === '/api/bootstrap') return json(res, { settings: settings.all(), state: publicState(), version: VERSION, update: updater.get(), notice: server.notice || null });
    if (p === '/api/version') return json(res, { version: VERSION });
    if (p === '/api/mode' && req.method === 'POST') {
      const body = await readBody(req);
      if (!VALID_MODES.includes(body.mode)) return json(res, { error: 'unknown mode' }, 400);
      settings.update({ gameMode: body.mode });
      // Picked by hand: stays until the game's log reports a different mode.
      state.modeOverride = (settings.get('followGameMode') && state.detectedMode && state.detectedMode !== body.mode) ? body.mode : null;
      broadcast('state', publicState());
      return json(res, { mode: effectiveMode(), settings: settings.all() });
    }
    if (p === '/api/maps') {
      const [maps, meta, season] = await Promise.all([td.getMaps(modeParam), td.getMapsMeta(), td.getSeason().catch(() => null)]);
      return json(res, { season: season?.data && await seasonRunning() ? season.data : null, maps: maps.data.map(({ looseLoot, ...m }) => ({ ...m, looseLootCount: looseLoot?.length || 0 })), meta: meta.data, stale: maps.stale || meta.stale, fetchedAt: maps.fetchedAt });
    }
    // Valuable loose loot on one map: spots whose items are worth at least `min` roubles each.
    // Labyrinth's trap chambers: steps, and where the keys, torch, handwheel, doors and switches are.
    if (p === '/api/maps/puzzles') {
      const [maps, items] = await Promise.all([td.getMaps(modeParam), td.getItems(modeParam)]);
      const m = maps.data.find(x => x.normalizedName === url.searchParams.get('map'));
      return json(res, { mode: modeParam, map: m?.normalizedName || null, ...labyrinth.puzzleSpots(m, items.data.items) });
    }
    if (p === '/api/maps/bpdocs') {
      const [maps, items] = await Promise.all([td.getMaps(modeParam), td.getItems(modeParam)]);
      const m = maps.data.find(x => x.normalizedName === url.searchParams.get('map'));
      const types = bpdocs.docTypes(items.data.items);
      const seasons = bpdocs.docSeasons(maps.data, types);
      return json(res, { mode: modeParam, map: m?.normalizedName || null, ...bpdocs.docSpots(m, types), seasons, reported: bpdocs.docReports(m?.normalizedName, seasons) });
    }
    if (p === '/api/maps/valuables') {
      const [maps, items] = await Promise.all([td.getMaps(modeParam), td.getItems(modeParam)]);
      const m = maps.data.find(x => x.normalizedName === url.searchParams.get('map'));
      const min = Math.max(0, Number(url.searchParams.get('min')) || 50000);
      const spots = m?.looseLoot || [];
      const ids = [...new Set(spots.flatMap(s => s.items))];
      const vals = new Map(stash.value(items.data.items, items.data.flea, settings.profile(modeParam), ids.map(id => ({ id, count: 1 }))).map(v => [v.id, v]));
      const out = [];
      for (const s of spots) {
        const worth = s.items.map(id => vals.get(id)).filter(v => v && v.each >= min).sort((a, b) => b.each - a.each);
        if (worth.length) out.push({ position: s.position, items: worth.map(v => ({ id: v.id, name: v.name, shortName: v.shortName, each: v.each, sellTo: v.sellTo, trader: v.trader })), others: s.items.length - worth.length });
      }
      return json(res, { mode: modeParam, map: m?.normalizedName || null, min, allSpots: spots.length, spots: out, fetchedAt: items.fetchedAt });
    }
    if (p === '/api/tasks') {
      const tasks = await getTasks(modeParam);
      // The ids of every gun and vest a kill step takes stay here: only the Item uses tab needs them.
      const slim = o => { const x = { ...o }; for (const k of ['weapons', 'weaponParts', 'wear', 'avoid']) if (x[k]) { const { ids, ...rest } = x[k]; x[k] = rest; } return x; };
      const list = tasks.data.map(t => (t.objectives?.some(o => o.weapons || o.weaponParts || o.wear || o.avoid) ? { ...t, objectives: t.objectives.map(slim) } : t));
      return json(res, { mode: modeParam, tasks: list, progress: progress.get(modeParam), stale: tasks.stale, fetchedAt: tasks.fetchedAt });
    }
    if (p === '/api/progress' && req.method === 'POST') {
      const body = await readBody(req);
      const mode = body.mode || effectiveMode();
      return json(res, await setWithPrereqs(mode, [{ taskId: body.taskId, status: body.status }], body.withPrereqs === true));
    }
    if (p === '/api/progress/bulk' && req.method === 'POST') {
      const body = await readBody(req);
      const mode = body.mode || effectiveMode();
      const items = Array.isArray(body.changes) ? body.changes.slice(0, 1000) : [];
      return json(res, await setWithPrereqs(mode, items, body.withPrereqs === true));
    }
    if (p === '/api/prereqs') {
      const { data: tasks } = await getTasks(modeParam);
      return json(res, { mode: modeParam, missing: missingPrerequisites(tasks, url.searchParams.get('taskId'), progress.get(modeParam)) });
    }
    if (p === '/api/quests/match' && req.method === 'POST') {
      const body = await readBody(req);
      const mode = body.mode || effectiveMode();
      const { data: tasks } = await getTasks(mode);
      const prog = progress.get(mode);
      const matches = matchQuestNames(String(body.text || '').slice(0, 100000), tasks).map(m => ({ ...m, current: prog[m.taskId] || null }));
      return json(res, { mode, matches });
    }
    if (p === '/api/progress/import-logs' && req.method === 'POST') {
      const body = await readBody(req).catch(() => ({}));
      const remap = {};
      for (const [a, b] of Object.entries(body?.remap || {})) if (VALID_MODES.includes(a) && VALID_MODES.includes(b)) remap[a] = b;
      return json(res, { ...await importLogHistory({ remap }), remap });
    }
    if (p === '/api/logs/report') {
      const folder = state.logs.folder || await findLogsFolder(settings.get('logsPath'));
      const taskLists = {};
      for (const m of VALID_MODES) {
        const { data } = await getTasks(m).catch(() => ({ data: [] }));
        taskLists[modeLabel(m)] = new Set(data.flatMap(t => [t.id, t.startMessageId, t.successMessageId, t.failMessageId]).filter(Boolean));
      }
      const a = state.logActivity;
      const head = `App shows: ${modeLabel(effectiveMode())}; live game session: mode ${a.mode ? modeLabel(a.mode) : 'not said yet'}${a.modeRaw ? ` ("${a.modeRaw}")` : ''}, ${a.chats} chat notifications (${a.unreadable} unreadable), ${a.quests} quest updates (${a.unknown} unknown${a.unknownIds?.length ? `: ${a.unknownIds.join(', ')}` : ''}${a.held ? `, ${a.held} held because the mode couldn't be told` : ''})${progress.season('pvp-season') ? `; PvP season character is for the season that began ${String(progress.season('pvp-season').start).slice(0, 10)}` : ''}`;
      return json(res, { text: `${head}\n${buildLogReport(folder, { taskLists, version: VERSION })}` });
    }
    // Old game log folders: a list first, deleted only when he confirms that list in the app.
    if (p === '/api/logs/cleanup' && req.method === 'GET') {
      const folder = state.logs.folder || await findLogsFolder(settings.get('logsPath'));
      if (!folder) return json(res, { found: false });
      const pv = previewLogCleanup(folder, { keep: watchedSession() });
      if (!pv.found) return json(res, { found: false });
      const token = crypto.randomBytes(12).toString('hex');
      logCleanupOffer = { token, folder, names: pv.folders.map(f => f.name), at: Date.now() };
      const { folders, ...rest } = pv;
      return json(res, { ...rest, token });
    }
    if (p === '/api/logs/cleanup' && req.method === 'POST') {
      const body = await readBody(req);
      const offer = logCleanupOffer;
      if (body.confirm !== true || !offer || body.token !== offer.token) return json(res, { error: 'Show the list again and confirm it.' }, 400);
      if (Date.now() - offer.at > 15 * 60e3) { logCleanupOffer = null; return json(res, { error: 'That list is old. Show it again and confirm it.' }, 400); }
      logCleanupOffer = null;
      const r = runLogCleanup(offer.folder, offer.names, { keep: watchedSession() });
      log.info?.(`log cleanup: removed ${r.removed.length} folders from ${offer.folder}`);
      return json(res, { found: r.found, folder: r.folder, removed: r.removed.length, size: r.size, left: r.left });
    }
    if (p === '/api/screenshots/recent') {
      const folder = screenshotsFolder();
      let files = [];
      try {
        files = fs.readdirSync(folder)
          .filter(n => IMAGE_EXT[path.extname(n).toLowerCase()])
          .map(n => { try { return { name: n, mtime: fs.statSync(path.join(folder, n)).mtimeMs }; } catch { return null; } })
          .filter(Boolean).sort((a, b) => b.mtime - a.mtime).slice(0, 12);
      } catch { /* folder missing */ }
      return json(res, { folder, files });
    }
    if (p === '/api/screenshots/file') {
      const name = url.searchParams.get('name') || '';
      const type = IMAGE_EXT[path.extname(name).toLowerCase()];
      if (!type || path.basename(name) !== name) return json(res, { error: 'bad name' }, 400);
      return fs.readFile(path.join(screenshotsFolder(), name), (err, buf) => {
        if (err) return json(res, { error: 'not found' }, 404);
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        res.end(buf);
      });
    }
    if (p === '/api/update') return json(res, updater.get());
    if (p === '/api/update/check' && req.method === 'POST') return json(res, await updater.check());
    if (p === '/api/update/install' && req.method === 'POST') {
      const u = updater.get();
      if (!u.canInstall) return json(res, { error: 'Updating itself works in TarkovFriend.exe on Windows. Download the new version from the release page.' }, 400);
      if (!u.available) return json(res, { error: 'No update to install.' }, 400);
      json(res, { started: true, version: u.latest }, 202);
      installUpdate().catch(err => note(`The update didn't install: ${err.message}`, 'warn'));
      return;
    }
    if (p === '/api/capture' && req.method === 'POST') {
      if (!capturer.supported) return json(res, { error: 'Screen capture works on Windows only. Drop or paste a picture instead.' }, 400);
      try {
        const body = await readBody(req).catch(() => ({}));
        const purpose = ['stash', 'quests', 'loot-scan', 'hideout'].includes(body.purpose) ? body.purpose : null;
        return json(res, await capturer.capture({ which: settings.get('captureScreen'), source: 'button', purpose }));
      } catch (err) {
        return json(res, { error: `Couldn't take the screenshot: ${err.message}` }, 500);
      }
    }
    // What the page read off a picture of the raid's extract list, or { clear: true } to take the marks off the map.
    if (p === '/api/raid/extracts' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.clear === true) { raidExtracts.set(null); return json(res, { ok: true }); }
      return json(res, { used: raidExtracts.read(body) });
    }
    // What the page read off a picture of the end-of-raid screen: { id, level, sure }. Or by hand, for one character:
    // { mode, use: true } takes the level that was held back, { mode, undo: true } puts the one from before back.
    if (p === '/api/raid/level' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.use && !body.undo) return json(res, { used: raidLevel.read(body) });
      if (!VALID_MODES.includes(body.mode)) return json(res, { error: 'unknown mode' }, 400);
      return json(res, { ok: body.use ? raidLevel.use(body.mode) : raidLevel.undo(body.mode), settings: settings.all() });
    }
    if (p === '/api/captures') return json(res, { supported: capturer.supported, hotkey: capturer.hotkey, hotkeys: capturer.hotkeys, items: capturer.store.list().map(it => ({ ...it, purpose: capturer.purposes?.get(it.id) || null, source: capturer.sources?.get(it.id) || null })) });
    if (p === '/api/captures/file') {
      const file = capturer.store.file(url.searchParams.get('id'));
      if (!file) return json(res, { error: 'bad id' }, 400);
      return fs.readFile(file, (err, buf) => {
        if (err) return json(res, { error: 'not found' }, 404);
        res.writeHead(200, { 'Content-Type': file.endsWith('.bmp') ? 'image/bmp' : 'image/png', 'Cache-Control': 'no-store' });
        res.end(buf);
      });
    }
    if (p === '/api/captures/clear' && req.method === 'POST') {
      const body = await readBody(req);
      const ids = Array.isArray(body.ids) ? body.ids.filter(x => typeof x === 'string') : null;
      const r = capturer.store.clear(ids);
      broadcast('captures-cleared', { ids });
      return json(res, r);
    }
    if (p === '/api/progress/reset' && req.method === 'POST') {
      const body = await readBody(req);
      if (body.confirm !== true) return json(res, { error: 'confirm required' }, 400);
      const mode = body.mode || effectiveMode();
      // The whole character starts over: quests, hideout, trader levels, set-aside items (all kept per mode
      // in progress), its PMC level and Intel Center, and game logs from before now are ignored for it.
      progress.reset(mode);
      const all = settings.update({ profiles: { [mode]: { ...PROFILE_DEFAULTS } } });
      raidLevel.typed(mode, { fresh: true });
      broadcast('progress', { mode, tasks: {} });
      broadcast('hideout', { mode, built: {} });
      broadcast('allergies', {});
      return json(res, { mode, tasks: {}, settings: all });
    }
    if (p === '/api/flea/search') {
      const [data, keep] = await Promise.all([td.getItems(modeParam), hideoutKeep(modeParam)]);
      const results = searchItems(data.data.items, url.searchParams.get('q'), 40)
        .map(item => ({ item, analysis: analyzeItem(item, data.data.flea, settings.profile(modeParam)), hideout: keep.get(item.id) || null }));
      return json(res, { mode: data.mode, requestedMode: modeParam, results, flea: data.data.flea, source: data.data.source, error: data.error || null, stale: data.stale, fetchedAt: data.fetchedAt });
    }
    // ---- stash value from a picture
    if (p === '/api/stash/items') {
      const data = await td.getItems(modeParam);
      return json(res, { mode: data.mode, items: stash.catalog(data.data.items), fetchedAt: data.fetchedAt });
    }
    if (p === '/api/stash/icon') {
      const id = url.searchParams.get('id') || '';
      const data = await td.getItems(modeParam);
      const it = data.data.items.find(x => x.id === id);
      if (!it?.grid) return json(res, { error: 'unknown item' }, 404);
      const buf = await icons.get(id, it.grid);
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'max-age=604800' });
      return res.end(buf);
    }
    if (p === '/api/stash/signatures') {
      if (req.method === 'POST') {
        const body = await readBody(req, 8e6);
        return json(res, { added: signatures.add(String(body.version || ''), body.sigs) });
      }
      const all = signatures.load();
      const version = url.searchParams.get('version') || '';
      return json(res, all.version === version ? { version, sigs: Object.fromEntries(Object.entries(all).filter(([k]) => k !== 'version')) } : { version, sigs: {} });
    }
    if (p === '/api/stash/value' && req.method === 'POST') {
      const body = await readBody(req);
      const mode = VALID_MODES.includes(body.mode) ? body.mode : effectiveMode();
      const data = await td.getItems(mode);
      const picks = (Array.isArray(body.items) ? body.items : []).slice(0, 2000).filter(x => x && typeof x.id === 'string');
      const results = stash.value(data.data.items, data.data.flea, settings.profile(mode), picks);
      return json(res, { mode, pricesFrom: data.mode, results, total: results.reduce((a, r) => a + r.total, 0), flea: data.data.flea, error: data.error || null, fetchedAt: data.fetchedAt });
    }
    // The mouse rests on something, and its name wasn't in the picture yet: one more look, if there's one left.
    if (p === '/api/loot/again' && req.method === 'POST') {
      const body = await readBody(req);
      return json(res, { again: capturer.lookAgain(body.rest, body.look) });
    }
    // In-raid loot check: prices like the stash reader, plus price per slot and what still needs the item.
    if (p === '/api/loot/value' && req.method === 'POST') {
      const body = await readBody(req);
      const mode = VALID_MODES.includes(body.mode) ? body.mode : effectiveMode();
      const [data, tasks, hideout] = await Promise.all([
        td.getItems(mode),
        getTasks(mode).catch(() => null),
        hideoutStillNeeded(mode),
      ]);
      const picks = (Array.isArray(body.items) ? body.items : []).slice(0, 500).filter(x => x && typeof x.id === 'string');
      const idx = loot.needsIndex(tasks?.data || [], progress.get(mode), hideout || []);
      // Only the season character has the Allergic trait.
      const allergic = mode === allergy.MODE ? allergy.allergicIds(data.data.items, progress.allergies(mode)) : new Set();
      const seller = { ...settings.profile(mode), lockedTraders: loot.lockedTraders(tasks?.data || [], progress.get(mode), progress.traders(mode)) };
      const results = loot.withNeeds(stash.value(data.data.items, data.data.flea, seller, picks), data.data.items, idx, allergic, progress.have(mode));
      let popup = null, popupWindow = null;
      const at = body.popupAt;
      if (at && Number.isFinite(at.x) && Number.isFinite(at.y) && results[0] && settings.get('lootPopup') && capturer.supported
        && (at.rest == null || at.rest === capturer.rest?.id)) { // not once the mouse rests on something else
        popup = await capturer.popup(at.x, at.y, loot.popupText(results[0]), 4000, at.rest).then(r => { popupWindow = r?.handle ? { handle: r.handle, drawn: r.drawn, byTitle: r.byTitle, rouble: r.rouble } : null; return r?.over ? POPUP_OVER[r.over] : r?.visible === false ? 'made but not showing' : 'shown'; }, err => `failed: ${err.message}`);
      }
      return json(res, { mode, pricesFrom: data.mode, results, allergic: [...allergic], hideoutKnown: !!hideout, questsKnown: !!tasks, popup, popupWindow, flea: data.data.flea, error: data.error || null, fetchedAt: data.fetchedAt });
    }
    // ---- hideout: levels built per character, what the next levels need, reading the Hideout screen
    if (p === '/api/hideout') {
      const mode = VALID_MODES.includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : effectiveMode();
      if (req.method === 'POST') {
        const body = await readBody(req);
        const m = VALID_MODES.includes(body.mode) ? body.mode : mode;
        const st = await td.getHideoutStations(m);
        const known = new Set(st.data.map(x => x.id));
        const levels = Object.fromEntries(Object.entries(body.levels || {}).filter(([id]) => known.has(id)));
        const built = progress.setHideout(m, levels, body.source === 'screenshot' ? 'screenshot' : 'manual');
        const intel = st.data.find(x => /intelligence/i.test(x.name) || x.key === 'intelligence-center');
        if (intel && intel.id in levels) settings.update({ profiles: { [m]: { intelCenter: Math.min(3, built[intel.id] || 0) } } });
        broadcast('hideout', { mode: m, built });
        return json(res, { mode: m, built, profile: settings.profile(m) });
      }
      const [st, items] = await Promise.all([td.getHideoutStations(mode), td.getItems(mode).catch(() => null)]);
      const built = progress.hideout(mode);
      const ids = new Set(st.data.flatMap(x => x.levels.flatMap(lv => lv.items.map(i => i.id))));
      const itemInfo = {};
      for (const it of items?.data?.items || []) {
        if (!ids.has(it.id)) continue;
        const a = analyzeItem(it, items.data.flea, settings.profile(mode));
        itemInfo[it.id] = { name: it.name, shortName: it.shortName, icon: it.icon || it.iconLink || null, buy: [a?.fleaPrice, a?.cheapestBuy?.priceRUB].filter(v => v > 0).reduce((m, v) => (m == null || v < m ? v : m), null) };
      }
      return json(res, { mode, stations: st.data, built, items: itemInfo, keep: hideoutLib.itemsToKeep(st.data, built), keepNext: hideoutLib.itemsToKeep(st.data, built, { nextOnly: true }), money: hideoutLib.moneyNeeded(st.data, built), moneyNext: hideoutLib.moneyNeeded(st.data, built, { nextOnly: true }), moneyIds: hideoutLib.MONEY, profile: settings.profile(mode), error: st.error || null, stale: st.stale, fetchedAt: st.fetchedAt });
    }
    // ---- ammo chart
    if (p === '/api/ammo') {
      const mode = VALID_MODES.includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : effectiveMode();
      const [items, tr] = await Promise.all([td.getItems(mode), td.getTrades(mode).catch(() => null)]);
      const t = ammoTable(items.data.items, items.data.flea, settings.profile(mode), levelsByName(mode, tr?.data?.traders), doneQuests(mode));
      return json(res, { mode, ...t, fleaLevel: items.data.flea?.minPlayerLevel ?? null, profile: settings.profile(mode), note: items.error || null, error: items.error || null, stale: items.stale, fetchedAt: items.fetchedAt });
    }
    // ---- hideout crafts and trader barters, with profit for this character
    if (p === '/api/trades' || p === '/api/trades/traders') {
      const mode = VALID_MODES.includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : effectiveMode();
      if (p === '/api/trades/traders' && req.method === 'POST') {
        const body = await readBody(req);
        const m = VALID_MODES.includes(body.mode) ? body.mode : effectiveMode();
        const tr = await td.getTrades(m);
        const known = new Set(tr.data.traders.map(x => x.id));
        const levels = progress.setTraders(m, Object.fromEntries(Object.entries(body.levels || {}).filter(([id]) => known.has(id))));
        broadcast('trades', { mode: m });
        return json(res, { mode: m, traderLevels: levels });
      }
      const [tr, items] = await Promise.all([td.getTrades(mode), td.getItems(mode)]);
      const done = doneQuests(mode);
      const rows = tradeTable({ crafts: tr.data.crafts, barters: tr.data.barters, items: items.data.items, flea: items.data.flea,
        profile: settings.profile(mode), built: progress.hideout(mode), traderLevels: progress.traders(mode), buyLevels: levelsByName(mode, tr.data.traders), done, taken: takenQuests(mode) });
      return json(res, { mode, rows, traders: tr.data.traders, traderLevels: progress.traders(mode), hideoutSet: Object.keys(progress.hideout(mode)).length > 0,
        fleaShut: !!items.data.flea?.shut, fleaLocked: (settings.profile(mode).playerLevel ?? 1) < (items.data.flea?.minPlayerLevel ?? 15), fleaLevel: items.data.flea?.minPlayerLevel ?? null,
        error: tr.error || items.error || null, stale: tr.stale || items.stale, fetchedAt: tr.fetchedAt });
    }
    // ---- guns, attachments, where to get them, and the quests that want a gun built
    if (p === '/api/gunsmith') {
      const mode = VALID_MODES.includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : effectiveMode();
      const [guns, items, tr, tasks] = await Promise.all([td.getGuns(mode), td.getItems(mode), td.getTrades(mode).catch(() => null), getTasks(mode).catch(() => null)]);
      const trades = tr?.data || { barters: [], traders: [] };
      return json(res, { mode, ...gunView({ guns, have: url.searchParams.get('have'), items: items.data, trades, tasks: tasks?.data || [], profile: settings.profile(mode), progress: progress.get(mode),
        levels: levelsByName(mode, trades.traders), done: doneQuests(mode), built: progress.hideout(mode) }), traderLevels: progress.traders(mode), error: guns.error || items.error || tr?.error || null });
    }
    // ---- the cultist circle: the cheapest things to sacrifice, and the fixed recipes
    if (p === '/api/circle') {
      const q = url.searchParams, on = k => q.get(k) === '1';
      if (req.method === 'POST') { // a one-time recipe ticked or unticked
        const body = await readBody(req);
        const m = VALID_MODES.includes(body.mode) ? body.mode : effectiveMode();
        if (!ONE_TIME.has(body.recipe)) return json(res, { error: 'not a one-time recipe' }, 400);
        const ticks = progress.setCircle(m, body.recipe, !!body.done);
        broadcast('circle', { mode: m });
        return json(res, { mode: m, done: Object.keys(ticks) });
      }
      const mode = VALID_MODES.includes(q.get('mode')) ? q.get('mode') : effectiveMode();
      // One guide says the season character and the regular PvP one use up the same recipes: each is told what the other has ticked.
      const other = { 'pvp-season': 'regular', regular: 'pvp-season' }[mode];
      const [items, guns, tr, tasks] = await Promise.all([td.getItems(mode), td.getGuns(mode).catch(err => ({ data: null, error: err.message })), td.getTrades(mode).catch(() => null), getTasks(mode).catch(() => null)]);
      const trades = tr?.data || { barters: [], traders: [] };
      return json(res, { mode, ...circleView({ items: items.data, guns: guns.data, trades, tasks: tasks?.data || [], profile: settings.profile(mode), levels: levelsByName(mode, trades.traders), done: doneQuests(mode), taken: takenQuests(mode),
        ticked: progress.circle(mode), elsewhere: other ? { mode: other, ticked: progress.circle(other) } : null, sw: { target: q.get('target') === '350' ? 350 : 400, flea: on('flea'), now: on('now'), barter: on('barter'), restock: on('restock'), amulet: on('amulet') } }),
        traderLevels: progress.traders(mode), error: items.error || guns.error || tr?.error || null });
    }
    // ---- every item open quests and the hideout still want
    if (p === '/api/needed') {
      const mode = VALID_MODES.includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : effectiveMode();
      if (req.method === 'POST') {
        const body = await readBody(req);
        const m = VALID_MODES.includes(body.mode) ? body.mode : mode;
        if (typeof body.id !== 'string' || !body.id) return json(res, { error: 'item id required' }, 400);
        progress.setHave(m, body.id, body.have);
        // Items of one name (the two Weapon cases) are one thing to count, as on Item uses.
        const ids = body.id.startsWith('any:') ? [body.id] : itemUsesLib.sameAs((await td.getItems(m).catch(() => null))?.data.items || [], body.id);
        const have = progress.setHave(m, ids, body.have);
        broadcast('needed', { mode: m, have: Object.fromEntries(ids.map(id => [id, have[id] || 0])) });
        return json(res, { mode: m, have });
      }
      const [items, tasks, hideout] = await Promise.all([td.getItems(mode), getTasks(mode).catch(() => null), hideoutStillNeeded(mode)]);
      const idx = loot.needsIndex(tasks?.data || [], progress.get(mode), hideout || []);
      return json(res, { mode, items: neededList(idx, items.data.items, progress.have(mode)), questsKnown: !!tasks, hideoutKnown: !!hideout, hideoutSet: Object.keys(progress.hideout(mode)).length > 0, fetchedAt: items.fetchedAt });
    }
    // ---- everything one item is for: ?q= finds items, ?id= tells all about one
    if (p === '/api/uses') {
      const q = url.searchParams, mode = VALID_MODES.includes(q.get('mode')) ? q.get('mode') : effectiveMode();
      const { world, missing, fetchedAt } = await usesOf(mode);
      if (!q.get('id')) return json(res, { mode, q: q.get('q') || '', ...itemUsesLib.findItems(world, q.get('q')), missing, fetchedAt });
      const found = itemUsesLib.itemUses(world, q.get('id'));
      if (!found) return json(res, { error: 'This character\'s item list doesn\'t have that item.' }, 404);
      return json(res, { mode, ...found, hideoutSet: Object.keys(progress.hideout(mode)).length > 0, fleaShut: !!world.d.flea?.shut, missing, fetchedAt });
    }
    // ---- the season character's Allergic trait
    if (p === '/api/allergies') {
      if (req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.id !== 'string' || !body.id) return json(res, { error: 'item id required' }, 400);
        if (body.state && !allergy.STATES.includes(body.state)) return json(res, { error: 'state must be allergic, safe or empty' }, 400);
        progress.setAllergy(allergy.MODE, body.id, body.state || null);
        broadcast('allergies', {});
        return json(res, { ok: true });
      }
      const list = r => allergy.allergyList(r.data.items, progress.allergies(allergy.MODE));
      let items = list(await td.getItems(allergy.MODE));
      if (!items.length) items = list(await td.getItems(allergy.MODE, { force: true })); // saved by a version that didn't note food and meds
      return json(res, { items, total: allergy.TOTAL });
    }
    // ---- battle pass documents tapped in by hand; one count for every mode
    if (p === '/api/documents') {
      if (req.method === 'POST') {
        const body = await readBody(req);
        if (body.newDay === true) docCount.newDay();
        else if ('limit' in body) {
          if (!VALID_MODES.includes(body.mode)) return json(res, { error: 'unknown mode' }, 400);
          docCount.setLimit(body.mode, body.limit);
        } else if (typeof body.id === 'string' && /^[0-9a-f]{24}$/.test(body.id) && (body.step === 1 || body.step === -1)) docCount.add(body.id, body.step);
        else return json(res, { error: 'a document id and a step of 1 or -1 are required' }, 400);
        broadcast('documents', {});
        return json(res, { ok: true });
      }
      const mode = VALID_MODES.includes(modeParam) ? modeParam : effectiveMode();
      const items = (await td.getItems(mode)).data.items;
      const types = bpdocs.docTypes(items), season = Math.max(...types.map(t => t.season || 0), 0);
      const icon = new Map(items.map(i => [i.id, i.icon || null]));
      return json(res, { mode, season, seasonName: season ? `Season ${season}` : '', pass: bpdocs.PASS[season] || null, types: types.filter(t => t.season === season).map(t => ({ id: t.id, name: t.name, icon: icon.get(t.id),
        // tarkov.dev has no picture yet for some of a new season's: the same kind from the season before looks alike.
        oldIcon: icon.get(types.find(x => x.season === season - 1 && x.name === t.name)?.id) || null })), ...docCount.view(mode) });
    }
    if (p === '/api/hideout/match' && req.method === 'POST') {
      const body = await readBody(req, 4e6);
      const mode = VALID_MODES.includes(body.mode) ? body.mode : effectiveMode();
      const st = await td.getHideoutStations(mode);
      const words = (Array.isArray(body.words) ? body.words : []).slice(0, 4000)
        .filter(w => w && typeof w.text === 'string')
        .map(w => ({ text: w.text.slice(0, 60), x0: Number(w.x0), y0: Number(w.y0), x1: Number(w.x1), y1: Number(w.y1) }));
      const found = hideoutLib.readHideoutWords(words, st.data);
      const built = progress.hideout(mode);
      return json(res, { mode, pmcLevel: found.pmcLevel, stations: found.stations.map(f => ({ ...f, current: built[f.stationId] || 0 })), playerLevel: settings.profile(mode).playerLevel });
    }
    if (p === '/api/settings') {
      if (req.method === 'POST') {
        const before = settings.all();
        const after = settings.update(await readBody(req));
        if (before.logsPath !== after.logsPath || before.screenshotsPath !== after.screenshotsPath) startTracking();
        let hotkey = capturer.hotkey;
        if (['captureHotkey', 'captureScreen', 'lootCheckHotkey', 'lootScanHotkey', 'lootHover', 'lootHoverMs'].some(k => before[k] !== after[k])) hotkey = await configureCapture();
        if (before.extractList !== after.extractList) raidExtracts.update();
        if (before.raidLevel !== after.raidLevel) raidLevel.update();
        for (const m of VALID_MODES) if (before.profiles[m].playerLevel !== after.profiles[m].playerLevel) raidLevel.typed(m);
        broadcast('state', publicState());
        return json(res, { settings: after, mode: effectiveMode(), hotkey, hotkeys: capturer.hotkeys, hover: capturer.hover, restartNeeded: before.lanAccess !== after.lanAccess || before.port !== after.port });
      }
      return json(res, settings.all());
    }
    if (p === '/api/refresh' && req.method === 'POST') {
      const m = effectiveMode();
      const parts = [['quests', td.getTasks(m, { force: true })], ['maps and markers', td.getMaps(m, { force: true })],
        ['item prices', td.getItems(m, { force: true })], ['map floors', td.getMapsMeta({ force: true })],
        ['hideout stations', td.getHideoutStations(m, { force: true })], ['crafts and barters', td.getTrades(m, { force: true })],];
      // Between seasons tarkov.dev may have no season dates, so those not answering isn't reported.
      td.getSeason({ force: true }).catch(() => null);
      const done = await Promise.allSettled(parts.map(x => x[1]));
      // What tarkov.dev didn't send: a saved copy with an error, or nothing at all.
      const failed = parts.map(([what], i) => ({ what, error: done[i].status === 'rejected' ? done[i].reason?.message : done[i].value?.error })).filter(x => x.error);
      return json(res, { ok: !failed.length, failed });
    }
    if (p.startsWith('/api/')) return json(res, { error: 'not found' }, 404);
    return serveStatic(p, res);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(err => {
      log.warn?.(`${req.url}: ${err.message}`);
      if (!res.headersSent) json(res, { error: err.message }, 502);
      else res.end();
    });
  });
  server.cleanGameShots = () => { if (settings.get('deleteGameShots')) return shotCleaner.clean(); shotCleaner.forget(); return 0; };
  server.stopAll = () => { pages.stop(); logWatcher?.stop(); shotWatcher?.stop(); clearInterval(extractTimer); raidExtracts.stop(); raidLevel.stop(); capturer.stop(); updater.stop(); clearInterval(autoTimer); for (const c of clients) c.end(); server.cleanGameShots(); };
  server.updater = updater;
  server.pages = pages;
  server.capturer = capturer;
  server.raidExtracts = raidExtracts;
  server.raidLevel = raidLevel;
  server.onGameEvent = onGameEvent;
  server.importLogHistory = importLogHistory;
  server.checkSeason = startNewSeasonIfDue;
  server.state = state;
  return server;
}

// Opens the UI in its own Edge window (app mode), or the default browser if Edge is missing.
function openAppWindow(url) {
  const { spawn } = require('child_process');
  const opts = { windowsHide: true, stdio: 'ignore', windowsVerbatimArguments: true };
  const edge = spawn('cmd', ['/c', `start "" msedge --app=${url}`], opts);
  edge.on('exit', code => { if (code !== 0) spawn('cmd', ['/c', `start "" ${url}`], opts); });
}

function modeLabel(m) { return { regular: 'PvP', pve: 'PvE', 'pvp-season': 'PvP season' }[m] || m; }

function json(res, data, code = 200) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > limit) { reject(new Error('body too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('bad JSON')); } });
    req.on('error', reject);
  });
}

function serveStatic(p, res) {
  const rel = p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

let started = false; // the app is up: from here on, a failure goes to the log, not in front of the game
let failing = false;
async function failed(err) {
  console.error(err?.stack || err);
  if (failing) return;
  failing = true;
  if (!started) await messageBox(`Tarkov Friend couldn't start.\n\n${err?.message || err}`);
  process.exit(1);
}

async function main() {
  const settings = new Settings();
  const logFile = logToFile(settings.dir);
  process.on('uncaughtException', failed);
  process.on('unhandledRejection', failed);
  const wantedPort = Number(process.env.PORT) || settings.get('port');
  const host = settings.get('lanAccess') ? '0.0.0.0' : '127.0.0.1';
  const noOpen = process.argv.includes('--no-open'), updated = process.argv.includes('--updated');
  // --no-open alone means someone else runs the app, so it stays until it's stopped. After an update it means
  // the window is open already and will reload.
  const withWindow = process.platform === 'win32' && (!noOpen || updated);
  let server = null, port = wantedPort, closing = false;
  const openWindow = () => openAppWindow(`http://localhost:${port}`);
  // Deletes the game's screenshots taken while the app was open, however the app is closed.
  const onClose = () => { if (closing) return; closing = true; try { server?.cleanGameShots(); } catch { /* best effort */ } };
  const quit = async () => {
    setTimeout(() => process.exit(0), 6000);
    try {
      server.stopAll();
      server.close(); server.closeAllConnections?.();
      await server.capturer.stopped();
    } catch (err) { console.error(err); }
    process.exit(0);
  };
  process.on('exit', onClose);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, () => { onClose(); process.exit(0); });

  // Settled before anything else starts: reading logs beside a copy that already runs would have both
  // writing the same files.
  const tryListen = p => new Promise(resolve => {
    const probe = http.createServer();
    probe.once('error', resolve);
    probe.listen(p, host, () => probe.close(() => resolve(null)));
  });
  const claim = await claimPort({ port: wantedPort, version: VERSION, tryListen });
  if (claim.action === 'leave') {
    console.log(`Tarkov Friend ${claim.version} is already running. Its window is opening.`);
    return;
  }
  port = claim.port;

  const progress = new Progress(settings.dir);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache') });
  server = createApp({ settings, progress, td, openWindow: process.platform === 'win32' ? openWindow : null, quit: withWindow ? quit : null });
  server.on('error', failed);
  if (port !== wantedPort) server.notice = `Port ${wantedPort} is used by another program, so Tarkov Friend is on ${port} this time.${settings.get('lanAccess') ? ` On your phone, use ${port} in the address.` : ''}`;
  server.listen(port, host, () => {
    started = true;
    console.log(`Tarkov Friend ${VERSION} is running: http://localhost:${port}`);
    if (host === '0.0.0.0') console.log('Phone access is on: open http://<this PC\'s IP>:' + port + ' on your phone.');
    console.log(`Data folder: ${settings.dir}`);
    console.log(`Messages are kept in ${logFile}`);
    if (withWindow) console.log('Tarkov Friend ends when you close its window.');
    if (withWindow) server.pages.expect();
    if (withWindow && !noOpen) openWindow();
    // Warm the cache so the first screen opens fast.
    const m = apiMode(settings.get('gameMode'));
    Promise.allSettled([td.getMapsMeta(), td.getMaps(m), td.getTasks(m)]).then(r => {
      const failed = r.filter(x => x.status === 'rejected');
      if (failed.length) console.warn(`Couldn't reach tarkov.dev yet: ${failed[0].reason.message}`);
    });
  });
}

if (require.main === module) {
  // From start.bat: start once more without a console window, and let the batch file's window close.
  if (process.argv.includes('--background')) {
    const args = [__filename, ...process.argv.slice(2).filter(a => a !== '--background')];
    require('child_process').spawn(process.execPath, args, { detached: true, windowsHide: true, stdio: 'ignore', cwd: __dirname }).unref();
  } else main().catch(failed);
}

module.exports = { createApp };
