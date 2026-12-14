'use strict';
const V = '1.0.0.5.42334';
const app = [
  `2026-12-14 21:01:02.123 -05:00|${V}|Info|application|Session mode: PvpSeason`,
  `2026-12-14 21:03:10.500 -05:00|${V}|Info|application|scene preset path:maps/customs_preset.bundle rcid:custom_scripts.ScenesPreset_Customs`,
  `2026-12-14 21:03:40.000 -05:00|${V}|Info|application|LocationLoaded:28.3 real:30.1`,
  `2026-12-14 21:04:05.000 -05:00|${V}|Info|application|TRACE-NetworkGameCreate profileStatus: 'Profileid: abc, Status: Busy, RaidMode: Online, Ip: 1.2.3.4, Port: 17000, Location: bigmap, Sid: x, GameMode: deathmatch, shortId: AB12CD'`,
  `2026-12-14 21:04:30.000 -05:00|${V}|Info|application|GameStarted:2.1 real:2.2`,
  '',
].join('\r\n');

const taskMsg = (type, templateId) => JSON.stringify({ type: 'new_message', eventId: 'e', dialogId: 'd', message: { _id: 'm', uid: 'u', type, dt: 1765764000, templateId, hasRewards: true } }, null, 2);

const notifications = [
  `2026-12-14 21:00:30.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived`,
  taskMsg(10, '5967530a86f77462ba22226b description'),
  `2026-12-14 21:20:00.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived`,
  taskMsg(12, '5967530a86f77462ba22226b successMessageText'),
  `2026-12-14 21:21:00.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived`,
  JSON.stringify({ type: 'new_message', message: { type: 1, text: 'hey', templateId: null } }, null, 2),
  `2026-12-14 21:25:00.000 -05:00|${V}|Info|notifications|Got notification | UserMatchOver`,
  JSON.stringify({ type: 'userMatchOver', location: 'bigmap', shortId: 'AB12CD' }, null, 2),
  '',
].join('\r\n');

module.exports = { app, notifications, taskMsg, V };
