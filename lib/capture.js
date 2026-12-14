'use strict';
// The app's own screenshot button and hotkey, for reading the quest list.
//
// How it captures: ordinary desktop screen capture (GDI CopyFromScreen), the same
// way the Snipping Tool or OBS display capture copy what is on a monitor.
// To pick the monitor it asks Windows where the window titled "EscapeFromTarkov" is.
// That is a window-manager question; it never opens, reads, hooks or injects into
// the game process. The hotkey uses RegisterHotKey, Windows' normal global shortcut,
// not a keyboard hook.
//
// Pictures live in the app's own temp folder and are deleted when the quest list is
// saved or cleared, and on the next start if the app was closed in between.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

// ------------------------------------------------------------------ hotkeys
const MODS = { ctrl: 2, control: 2, alt: 1, shift: 4, win: 8 };
const NAMED_KEYS = {
  pause: 0x13, insert: 0x2d, ins: 0x2d, home: 0x24, end: 0x23, pageup: 0x21, pgup: 0x21,
  pagedown: 0x22, pgdn: 0x22, delete: 0x2e, del: 0x2e, scrolllock: 0x91,
};

// "Ctrl+Shift+F9" -> { mods: 6, vk: 0x78, label: 'Ctrl+Shift+F9' }. '' means off.
// Throws with a plain message when the combination won't work.
function parseHotkey(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const parts = raw.split('+').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  let mods = 0;
  const modNames = [];
  for (const p of parts.slice(0, -1)) {
    const m = MODS[p.toLowerCase()];
    if (!m) throw new Error(`"${p}" isn't a key I can combine. Use Ctrl, Alt, Shift or Win.`);
    if (!(mods & m)) modNames.push({ 1: 'Alt', 2: 'Ctrl', 4: 'Shift', 8: 'Win' }[m]);
    mods |= m;
  }
  const keyText = parts[parts.length - 1];
  const k = keyText.toLowerCase().replace(/\s+/g, '');
  let vk = null, keyLabel = keyText.toUpperCase(), plainKey = false;
  let m;
  if ((m = /^f([1-9]|1\d|2[0-4])$/.exec(k))) { vk = 0x6f + Number(m[1]); keyLabel = `F${m[1]}`; }
  else if ((m = /^(?:numpad|num)([0-9])$/.exec(k))) { vk = 0x60 + Number(m[1]); keyLabel = `Num${m[1]}`; }
  else if (/^[a-z]$/.test(k)) { vk = k.toUpperCase().charCodeAt(0); plainKey = true; }
  else if (/^[0-9]$/.test(k)) { vk = k.charCodeAt(0); plainKey = true; }
  else if (NAMED_KEYS[k]) { vk = NAMED_KEYS[k]; keyLabel = keyText[0].toUpperCase() + keyText.slice(1); }
  else if (k === 'printscreen' || k === 'prtsc' || k === 'prtscr') throw new Error('Print Screen is the game\'s own screenshot key. Pick another key, like F9.');
  else throw new Error(`I don't know the key "${keyText}". Try an F key (F9), a letter or number with Ctrl or Alt, or Pause, Insert or Home.`);
  if (plainKey && !(mods & (1 | 2 | 8))) throw new Error('A letter or number on its own would stop working in the game. Add Ctrl or Alt, like Ctrl+Shift+Q.');
  const label = [...modNames.sort((a, b) => ['Ctrl', 'Alt', 'Shift', 'Win'].indexOf(a) - ['Ctrl', 'Alt', 'Shift', 'Win'].indexOf(b)), keyLabel].join('+');
  return { mods, vk, label };
}

// ------------------------------------------------------------- temp folder
const ID_RE = /^cap-\d{13}-\d{1,6}\.png$/;

class CaptureStore {
  constructor(dir) {
    this.dir = dir;
    this.seq = 0;
    fs.mkdirSync(dir, { recursive: true });
    this.wipedOnStart = this.clear().removed;
  }
  newPath() {
    const id = `cap-${Date.now()}-${++this.seq}.png`;
    return { id, file: path.join(this.dir, id) };
  }
  list() {
    let names = [];
    try { names = fs.readdirSync(this.dir).filter(n => ID_RE.test(n)); } catch { /* gone */ }
    return names.map(id => {
      try { const st = fs.statSync(path.join(this.dir, id)); return { id, at: st.mtimeMs, size: st.size }; } catch { return null; }
    }).filter(Boolean).sort((a, b) => a.at - b.at);
  }
  file(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    return path.join(this.dir, id);
  }
  // Deletes the given pictures, or all of them. Only touches files this app named.
  clear(ids) {
    let names;
    try { names = fs.readdirSync(this.dir); } catch { return { removed: 0 }; }
    const wanted = Array.isArray(ids) ? new Set(ids) : null;
    let removed = 0;
    for (const n of names) {
      if (!ID_RE.test(n) && !/^cap-.*\.tmp$/.test(n)) continue;
      if (wanted && !wanted.has(n)) continue;
      try { fs.unlinkSync(path.join(this.dir, n)); removed++; } catch { /* in use or gone */ }
    }
    return { removed };
  }
}

// ----------------------------------------------------------- Windows helper
const HELPER_PS1 = String.raw`
$ErrorActionPreference = 'Stop'
$src = @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public static class TFCapture {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hWnd, uint min, uint max);
  [DllImport("user32.dll")] static extern bool PostThreadMessage(uint tid, uint msg, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [StructLayout(LayoutKind.Sequential)]
  public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }

  public static void Init() { try { SetProcessDPIAware(); } catch { } }

  public static string Screens() {
    var parts = new System.Collections.Generic.List<string>();
    foreach (Screen s in Screen.AllScreens) parts.Add(s.Bounds.Width + "x" + s.Bounds.Height + (s.Primary ? "*" : ""));
    return string.Join(",", parts.ToArray());
  }

  // which: "game" (the monitor the game window is on, else the main one), "primary", or a monitor number from 1.
  public static string Capture(string which, string path) {
    Screen s = null;
    string picked = "primary";
    if (which == "game") {
      IntPtr h = FindWindow(null, "EscapeFromTarkov");
      if (h != IntPtr.Zero) { s = Screen.FromHandle(h); picked = "game"; }
    } else {
      int i;
      if (int.TryParse(which, out i) && i >= 1 && i <= Screen.AllScreens.Length) { s = Screen.AllScreens[i - 1]; picked = "monitor" + i; }
    }
    if (s == null) s = Screen.PrimaryScreen;
    Rectangle b = s.Bounds;
    string tmp = path + ".tmp";
    using (Bitmap bmp = new Bitmap(b.Width, b.Height, PixelFormat.Format24bppRgb)) {
      using (Graphics g = Graphics.FromImage(bmp)) {
        g.CopyFromScreen(b.Left, b.Top, 0, 0, b.Size, CopyPixelOperation.SourceCopy);
      }
      bmp.Save(tmp, ImageFormat.Png);
    }
    System.IO.File.Move(tmp, path);
    return picked + "\t" + b.Width + "x" + b.Height;
  }

  static Thread hotThread;
  static uint hotTid;
  static volatile int hotState;

  public static bool StartHotkey(uint mods, uint vk) {
    StopHotkey();
    hotState = 0;
    ManualResetEvent ready = new ManualResetEvent(false);
    hotThread = new Thread(() => {
      hotTid = GetCurrentThreadId();
      MSG m;
      bool ok = RegisterHotKey(IntPtr.Zero, 1, mods | 0x4000, vk);
      hotState = ok ? 1 : 2;
      ready.Set();
      if (!ok) return;
      while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) {
        if (m.message == 0x0312) { Console.Out.WriteLine("PRESSED"); Console.Out.Flush(); }
      }
      UnregisterHotKey(IntPtr.Zero, 1);
    });
    hotThread.IsBackground = true;
    hotThread.Start();
    ready.WaitOne(3000);
    return hotState == 1;
  }

  public static void StopHotkey() {
    if (hotThread != null && hotThread.IsAlive) {
      PostThreadMessage(hotTid, 0x0012, IntPtr.Zero, IntPtr.Zero);
      hotThread.Join(2000);
    }
    hotThread = null;
  }
}
'@
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition $src
[TFCapture]::Init()
[Console]::Out.WriteLine("READY{{BT}}t" + [TFCapture]::Screens())
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null -or $line -eq 'QUIT') { break }
  $p = $line -split "{{BT}}t"
  try {
    switch ($p[0]) {
      'CAPTURE' {
        $r = [TFCapture]::Capture($p[1], $p[2])
        if ($p[3] -eq 'sound') { [System.Media.SystemSounds]::Asterisk.Play() }
        [Console]::Out.WriteLine("CAPTURED{{BT}}t" + $r)
      }
      'HOTKEY' {
        if ([TFCapture]::StartHotkey([uint32]$p[1], [uint32]$p[2])) { [Console]::Out.WriteLine('HOTKEY_OK') } else { [Console]::Out.WriteLine('HOTKEY_FAIL') }
      }
      'NOHOTKEY' { [TFCapture]::StopHotkey(); [Console]::Out.WriteLine('NOHOTKEY_OK') }
      default { [Console]::Out.WriteLine("ERROR{{BT}}tunknown command") }
    }
  } catch {
    [Console]::Out.WriteLine("ERROR{{BT}}t" + ($_.Exception.Message -replace "\r?\n", ' '))
  }
  [Console]::Out.Flush()
}
[TFCapture]::StopHotkey()
`.replace(/\{\{BT\}\}/g, '`');

// Talks to one long-lived PowerShell process, one request at a time.
// Lines from it: READY, CAPTURED, HOTKEY_OK/FAIL, NOHOTKEY_OK, ERROR, and PRESSED (any time).
class WindowsHelper extends EventEmitter {
  constructor({ scriptDir, spawnFn = spawn, log = console } = {}) {
    super();
    this.scriptDir = scriptDir;
    this.spawnFn = spawnFn;
    this.log = log;
    this.proc = null;
    this.ready = null;
    this.waiting = []; // resolvers for replies, in order
    this.chain = Promise.resolve();
  }
  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const script = path.join(this.scriptDir, 'capture-helper.ps1');
      fs.mkdirSync(this.scriptDir, { recursive: true });
      fs.writeFileSync(script, HELPER_PS1.replace(/\r?\n/g, '\r\n'));
      const proc = this.spawnFn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      this.proc = proc;
      let buf = '', err = '', started = false;
      const timer = setTimeout(() => { if (!started) { reject(new Error('The screen capture helper took too long to start.')); this.stop(); } }, 30000);
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', chunk => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).replace(/\r$/, '');
          buf = buf.slice(i + 1);
          if (!line) continue;
          if (line.startsWith('READY')) { started = true; clearTimeout(timer); this.screens = line.split('\t')[1] || ''; resolve(); continue; }
          if (line === 'PRESSED') { this.emit('pressed'); continue; }
          const w = this.waiting.shift();
          if (w) w(line); else this.log.warn?.(`capture helper: ${line}`);
        }
      });
      proc.stderr?.setEncoding('utf8');
      proc.stderr?.on('data', d => { err += d; if (err.length > 4000) err = err.slice(-4000); });
      proc.on('error', e => { clearTimeout(timer); reject(new Error(`Couldn't start Windows PowerShell for screen capture: ${e.message}`)); });
      proc.on('exit', code => {
        clearTimeout(timer);
        const msg = err.trim().split(/\r?\n/).slice(-3).join(' ') || `exit code ${code}`;
        if (!started) reject(new Error(`The screen capture helper stopped: ${msg}`));
        for (const w of this.waiting.splice(0)) w(`ERROR\tThe screen capture helper stopped: ${msg}`);
        this.proc = null; this.ready = null;
        this.emit('exit', code);
      });
    });
    this.ready.catch(() => { this.ready = null; });
    return this.ready;
  }
  request(line, timeoutMs = 20000) {
    const run = async () => {
      await this.start();
      return new Promise(resolve => {
        const t = setTimeout(() => { const i = this.waiting.indexOf(done); if (i >= 0) this.waiting.splice(i, 1); resolve('ERROR\tThe screen capture took too long.'); }, timeoutMs);
        const done = reply => { clearTimeout(t); resolve(reply); };
        this.waiting.push(done);
        this.proc.stdin.write(line + '\n');
      });
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }
  async capture(which, file, { sound = false } = {}) {
    const reply = await this.request(['CAPTURE', which, file, sound ? 'sound' : ''].join('\t'));
    const [kind, a, b] = reply.split('\t');
    if (kind !== 'CAPTURED') throw new Error(kind === 'ERROR' ? a : `Unexpected reply: ${reply}`);
    return { picked: a, size: b };
  }
  async setHotkey(hk) {
    if (!hk) {
      if (!this.proc) return true;
      await this.request('NOHOTKEY');
      return true;
    }
    const reply = await this.request(['HOTKEY', hk.mods, hk.vk].join('\t'));
    return reply === 'HOTKEY_OK';
  }
  stop() {
    if (!this.proc) return;
    try { this.proc.stdin.write('QUIT\n'); this.proc.stdin.end(); } catch { /* closed */ }
    const p = this.proc;
    setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, 1500).unref?.();
  }
}

// Ties the store, the helper and the settings together for the server.
class Capturer extends EventEmitter {
  constructor({ store, helper = null, platform = process.platform, log = console }) {
    super();
    this.store = store;
    this.helper = helper;
    this.platform = platform;
    this.log = log;
    this.hotkey = { label: '', status: 'off', error: null };
    if (helper) helper.on('pressed', () => this.onHotkey());
  }
  get supported() { return !!this.helper; }
  async capture({ which = 'game', source = 'button', sound = false, purpose = null } = {}) {
    if (!this.helper) throw new Error('Screen capture works on Windows only. Drop or paste a picture instead.');
    const { id, file } = this.store.newPath();
    const info = await this.helper.capture(which, file, { sound });
    // What the picture is for (quest list or stash), when a button asked; the hotkey leaves it to the app window.
    if (purpose) (this.purposes ||= new Map()).set(id, purpose);
    const item = { id, at: Date.now(), source, screen: info.picked, size: info.size, purpose };
    this.emit('captured', item);
    return item;
  }
  async onHotkey() {
    try { await this.capture({ which: this.which || 'game', source: 'hotkey', sound: true }); }
    catch (err) { this.emit('failed', err); }
  }
  // Applies the hotkey and monitor settings. Returns the hotkey status.
  async configure({ captureHotkey = '', captureScreen = 'game' } = {}) {
    this.which = captureScreen || 'game';
    let hk;
    try { hk = parseHotkey(captureHotkey); }
    catch (err) { this.hotkey = { label: captureHotkey, status: 'invalid', error: err.message }; if (this.helper?.proc) await this.helper.setHotkey(null).catch(() => {}); return this.hotkey; }
    if (!hk) {
      if (this.helper) await this.helper.setHotkey(null).catch(() => {});
      this.hotkey = { label: '', status: 'off', error: null };
      return this.hotkey;
    }
    if (!this.helper) { this.hotkey = { label: hk.label, status: 'unsupported', error: 'The hotkey works on Windows only.' }; return this.hotkey; }
    try {
      const ok = await this.helper.setHotkey(hk);
      this.hotkey = ok ? { label: hk.label, status: 'on', error: null }
        : { label: hk.label, status: 'taken', error: `${hk.label} is already used by another program. Pick another key.` };
    } catch (err) {
      this.hotkey = { label: hk.label, status: 'error', error: err.message };
    }
    return this.hotkey;
  }
  stop() { this.helper?.stop(); }
}

module.exports = { parseHotkey, CaptureStore, WindowsHelper, Capturer, HELPER_PS1 };
