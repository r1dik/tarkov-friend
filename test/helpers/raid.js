'use strict';
// Made-up game logs and screenshot names for one or more raids, written the way the game writes them.
const fs = require('fs');
const path = require('path');
const V = '1.0.0.5.42334';
const two = n => String(n).padStart(2, '0');
// The game's log time, in this computer's own time zone.
function logTime(ms) {
  const d = new Date(ms), o = -d.getTimezoneOffset(), a = Math.abs(o);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')} ${o < 0 ? '-' : '+'}${two(Math.floor(a / 60))}:${two(a % 60)}`;
}
const line = (ms, text, log = 'application') => `${logTime(ms)}|${V}|Info|${log}|${text}\r\n`;

class FakeGame {
  // root: an empty folder. Makes Logs and Screenshots in it.
  constructor(root) {
    this.logs = path.join(root, 'Logs');
    this.shots = path.join(root, 'Screenshots');
    fs.mkdirSync(this.logs, { recursive: true });
    fs.mkdirSync(this.shots, { recursive: true });
    this.n = 0;
  }
  // The game is started: a new log folder.
  launch(ms = Date.now(), mode = 'Regular') {
    const d = new Date(ms), day = `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`, name = `${day}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}_${V}`;
    this.dir = path.join(this.logs, `log_${name}_${++this.n}`);
    fs.mkdirSync(this.dir);
    this.app = path.join(this.dir, `${name} application_000.log`);
    this.note = path.join(this.dir, `${name} notifications_000.log`);
    fs.appendFileSync(this.app, line(ms, `Session mode: ${mode}`));
    return this;
  }
  loading(ms, location, id, { local = false, profile = 'abc' } = {}) {
    fs.appendFileSync(this.app, line(ms, `TRACE-NetworkGameCreate profileStatus: 'Profileid: ${profile}, Status: Busy, RaidMode: ${local ? 'Local' : 'Online'}, Ip: 1.2.3.4, Port: 17000, Location: ${location}, Sid: x, GameMode: deathmatch, shortId: ${id || ''}'`));
    return this;
  }
  started(ms) { fs.appendFileSync(this.app, line(ms, 'GameStarted:2.1 real:2.2')); return this; }
  say(ms, text) { fs.appendFileSync(this.app, line(ms, text)); return this; }
  menu(ms) { return this.say(ms, 'SelectProfile ProfileId:abc AccountId:123'); }
  over(ms, location, id) { fs.appendFileSync(this.note, `${line(ms, 'Got notification | UserMatchOver', 'notifications')}${JSON.stringify({ type: 'userMatchOver', location, shortId: id }, null, 2)}\r\n`); return this; }
  // Presses the screenshot key: x, y, z and which way he looks, in degrees.
  shot(ms, [x, y, z], yaw = 0) {
    const d = new Date(ms), a = yaw * Math.PI / 360, f = v => v.toFixed(2);
    const name = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}[${two(d.getHours())}-${two(d.getMinutes())}]_${f(x)}, ${f(y)}, ${f(z)}_0.00000, ${Math.sin(a).toFixed(5)}, 0.00000, ${Math.cos(a).toFixed(5)}_10.23 (${this.n}${two(d.getSeconds())}).png`;
    const file = path.join(this.shots, name);
    fs.writeFileSync(file, '');
    fs.utimesSync(file, ms / 1000, ms / 1000);
    return name;
  }
}
module.exports = { FakeGame, logTime };
