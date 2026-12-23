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
const ID_RE = /^cap-\d{13}-\d{1,6}\.(png|bmp)$/;

class CaptureStore {
  constructor(dir) {
    this.dir = dir;
    this.seq = 0;
    fs.mkdirSync(dir, { recursive: true });
    this.wipedOnStart = this.clear().removed;
  }
  // Loot checks are saved as BMP: much quicker to write than PNG, and read at once then deleted.
  newPath(ext = 'png') {
    const id = `cap-${Date.now()}-${++this.seq}.${ext === 'bmp' ? 'bmp' : 'png'}`;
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
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr hWnd, int id, uint mods, uint vk);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr hWnd, int id);
  [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr hWnd, uint min, uint max);
  [DllImport("user32.dll")] static extern bool PostThreadMessage(uint tid, uint msg, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }

  public static void Init() { try { SetProcessDPIAware(); } catch { } }

  public static string Screens() {
    var parts = new System.Collections.Generic.List<string>();
    foreach (Screen s in Screen.AllScreens) parts.Add(s.Bounds.Width + "x" + s.Bounds.Height + (s.Primary ? "*" : ""));
    return string.Join(",", parts.ToArray());
  }

  // which: "game" (the monitor the game window is on, else the main one), "primary", a monitor number from 1,
  // or "cursor": a box around the mouse pointer, 14 by 8 inventory cells, for checking the item under it.
  public static string Capture(string which, string path) {
    Screen s = null;
    string picked = "primary";
    if (which == "cursor") {
      Point c = Cursor.Position;
      Screen cs = Screen.FromPoint(c);
      Rectangle sb = cs.Bounds;
      // A box around the pointer, 6 cells to its left, 12 to its right (the game's name box opens that
      // way) and 5 up and down: enough grid around the item to see where it starts and ends, and a third
      // of a 4K screen to save and read (the user, Dec 18: make it snappier).
      double cell = 63.0 * sb.Height / 1080.0;
      int left = Math.Max(sb.Left, (int)(c.X - 6 * cell)), right = Math.Min(sb.Right, (int)(c.X + 12 * cell));
      int top = Math.Max(sb.Top, (int)(c.Y - 5 * cell)), bottom = Math.Min(sb.Bottom, (int)(c.Y + 5 * cell));
      int w = right - left, h = bottom - top;
      string tmpc = path + ".tmp";
      using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
        using (Graphics g = Graphics.FromImage(bmp)) g.CopyFromScreen(left, top, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
        bmp.Save(tmpc, path.EndsWith(".bmp") ? ImageFormat.Bmp : ImageFormat.Png);
      }
      System.IO.File.Move(tmpc, path);
      return "cursor\t" + w + "x" + h + "\t" + (c.X - left) + "," + (c.Y - top) + "\t" + c.X + "," + c.Y + "\t" + sb.Width + "x" + sb.Height;
    }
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
  static string hotResult;

  // spec: "id:mods:vk,id:mods:vk". Answers "id:ok,id:fail" for each.
  public static string StartHotkeys(string spec) {
    StopHotkey();
    hotResult = "";
    ManualResetEvent ready = new ManualResetEvent(false);
    hotThread = new Thread(() => {
      hotTid = GetCurrentThreadId();
      var ids = new System.Collections.Generic.List<int>();
      var res = new System.Collections.Generic.List<string>();
      foreach (string part in (spec ?? "").Split(',')) {
        string[] f = part.Split(':');
        if (f.Length != 3) continue;
        int id = int.Parse(f[0]);
        bool ok = RegisterHotKey(IntPtr.Zero, id, uint.Parse(f[1]) | 0x4000, uint.Parse(f[2]));
        if (ok) ids.Add(id);
        res.Add(id + ":" + (ok ? "ok" : "fail"));
      }
      hotResult = string.Join(",", res.ToArray());
      ready.Set();
      if (ids.Count == 0) return;
      MSG m;
      while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) {
        if (m.message == 0x0312) { Console.Out.WriteLine("PRESSED\t" + m.wParam.ToInt32()); Console.Out.Flush(); }
      }
      foreach (int id in ids) UnregisterHotKey(IntPtr.Zero, id);
    });
    hotThread.IsBackground = true;
    hotThread.Start();
    ready.WaitOne(3000);
    return hotResult;
  }

  public static void StopHotkey() {
    if (hotThread != null && hotThread.IsAlive) {
      PostThreadMessage(hotTid, 0x0012, IntPtr.Zero, IntPtr.Zero);
      hotThread.Join(2000);
    }
    hotThread = null;
  }

  // Optional hover check: when the pointer has rested in one place for a moment while the game window
  // is in front, say so once ("RESTED x,y"). It only asks Windows where the pointer is and which window
  // is in front, like any desktop program can; it never reads, hooks or sends anything to the game.
  // The pointer has to move before the next rest counts. A pointer parked in the middle of the game
  // window is the game's own aiming lock, not someone pointing at an item, so it never counts.
  static Thread hoverThread;
  static volatile bool hoverOn;
  public static string StartHover(int ms, string title) {
    StopHover();
    if (ms <= 0) return "off";
    hoverOn = true;
    hoverThread = new Thread(() => {
      Point last = Cursor.Position; DateTime since = DateTime.UtcNow; bool fired = true;
      while (hoverOn) {
        Thread.Sleep(50);
        Point c = Cursor.Position;
        if (Math.Abs(c.X - last.X) > 4 || Math.Abs(c.Y - last.Y) > 4) { last = c; since = DateTime.UtcNow; fired = false; continue; }
        if (fired || (DateTime.UtcNow - since).TotalMilliseconds < ms) continue;
        fired = true;
        IntPtr game = FindWindow(null, title);
        if (game == IntPtr.Zero || GetForegroundWindow() != game) continue;
        RECT r;
        if (GetWindowRect(game, out r) && Math.Abs(c.X - (r.Left + r.Right) / 2) <= 4 && Math.Abs(c.Y - (r.Top + r.Bottom) / 2) <= 4) continue;
        Console.Out.WriteLine("RESTED\t" + c.X + "," + c.Y); Console.Out.Flush();
      }
    });
    hoverThread.IsBackground = true;
    hoverThread.Start();
    return "on";
  }
  public static void StopHover() {
    hoverOn = false;
    if (hoverThread != null && hoverThread.IsAlive) hoverThread.Join(1000);
    hoverThread = null;
  }

  // A small price note next to the mouse: its own window, always on top, never takes focus or
  // clicks, and goes away by itself. It is a separate window; nothing is drawn into the game.
  class Popup : Form {
    public Label text = new Label();
    public Popup() {
      FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; StartPosition = FormStartPosition.Manual;
      BackColor = Color.FromArgb(20, 22, 24); ForeColor = Color.FromArgb(235, 235, 230); Opacity = 0.92; Text = "TarkovFriendPopup";
      text.AutoSize = true; text.Font = new Font("Segoe UI", 11f); text.Padding = new Padding(8, 6, 8, 6); text.Location = new Point(0, 0);
      Controls.Add(text);
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams {
      get { CreateParams cp = base.CreateParams; cp.ExStyle |= 0x8 | 0x20 | 0x80 | 0x08000000; return cp; } // topmost, click-through, tool window, no activate
    }
  }
  static Popup popup;
  static System.Windows.Forms.Timer popupTimer;
  static void EnsurePopup() {
    if (popup != null) return;
    ManualResetEvent ready = new ManualResetEvent(false);
    Thread t = new Thread(() => {
      popup = new Popup();
      IntPtr h = popup.Handle;
      popupTimer = new System.Windows.Forms.Timer();
      popupTimer.Tick += (o, e) => { popupTimer.Stop(); popup.Hide(); };
      ready.Set();
      Application.Run();
    });
    t.SetApartmentState(ApartmentState.STA);
    t.IsBackground = true;
    t.Start();
    ready.WaitOne(5000);
  }
  public static string ShowPopup(int x, int y, string body, int ms) {
    EnsurePopup();
    if (popup == null || !popup.IsHandleCreated) return "ERROR\tthe popup window could not be made";
    string result = "";
    popup.Invoke((Action)(() => {
      popup.text.Text = body.Replace("|", Environment.NewLine);
      Size sz = popup.text.PreferredSize;
      Rectangle sb = Screen.FromPoint(new Point(x, y)).Bounds;
      int px = Math.Min(x + 24, sb.Right - sz.Width - 4), py = Math.Min(y + 24, sb.Bottom - sz.Height - 4);
      popup.Bounds = new Rectangle(px, py, sz.Width, sz.Height);
      if (!popup.Visible) popup.Show();
      popupTimer.Stop(); popupTimer.Interval = Math.Max(500, ms); popupTimer.Start();
      result = "POPUP_OK\t" + popup.Handle.ToInt64() + "\t" + (popup.Visible ? "visible" : "hidden") + "\t" + (IsWindowVisible(popup.Handle) ? "drawn" : "not-drawn") + "\t" + FindWindow(null, "TarkovFriendPopup").ToInt64() + "\t" + (popup.text.Text.IndexOf('\u20BD') >= 0 ? "rouble" : "no-rouble");
    }));
    return result;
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
      'HOTKEYS' { [Console]::Out.WriteLine("HOTKEYS{{BT}}t" + [TFCapture]::StartHotkeys($p[1])) }
      'POPUP' { [Console]::Out.WriteLine([TFCapture]::ShowPopup([int]$p[1], [int]$p[2], [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[3])), [int]$p[4])) }
      'NOHOTKEY' { [TFCapture]::StopHotkey(); [Console]::Out.WriteLine('NOHOTKEY_OK') }
      'HOVER' { [Console]::Out.WriteLine("HOVER{{BT}}t" + [TFCapture]::StartHover([int]$p[1], $p[2])) }
      default { [Console]::Out.WriteLine("ERROR{{BT}}tunknown command") }
    }
  } catch {
    [Console]::Out.WriteLine("ERROR{{BT}}t" + ($_.Exception.Message -replace "\r?\n", ' '))
  }
  [Console]::Out.Flush()
}
[TFCapture]::StopHotkey()
[TFCapture]::StopHover()
`.replace(/\{\{BT\}\}/g, '`');

// Talks to one long-lived PowerShell process, one request at a time.
// Lines from it: READY, CAPTURED, HOTKEYS, HOVER, POPUP_OK, NOHOTKEY_OK, ERROR, and PRESSED <id> or RESTED <x,y> (any time).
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
          if (line.startsWith('PRESSED')) { this.emit('pressed', Number(line.split('\t')[1]) || 1); continue; }
          if (line.startsWith('RESTED')) { const [x, y] = String(line.split('\t')[1]).split(',').map(Number); this.emit('rested', { x, y }); continue; }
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
    const [kind, a, b, c, d, e] = reply.split('\t');
    if (kind !== 'CAPTURED') throw new Error(kind === 'ERROR' ? a : `Unexpected reply: ${reply}`);
    const out = { picked: a, size: b };
    if (a === 'cursor') {
      const [cx, cy] = String(c).split(',').map(Number), [sx, sy] = String(d).split(',').map(Number);
      Object.assign(out, { cursor: { x: cx, y: cy }, screenCursor: { x: sx, y: sy }, screenSize: e });
    }
    return out;
  }
  // keys: { id: { mods, vk } } for every hotkey that should be on. Answers { id: true|false }.
  async setHotkeys(keys) {
    const ids = Object.keys(keys || {}).filter(id => keys[id]);
    if (!ids.length) {
      if (!this.proc) return {};
      await this.request('NOHOTKEY');
      return {};
    }
    const reply = await this.request(['HOTKEYS', ids.map(id => `${id}:${keys[id].mods}:${keys[id].vk}`).join(',')].join('\t'));
    const out = {};
    for (const part of (reply.split('\t')[1] || '').split(',')) { const [id, r] = part.split(':'); if (id) out[id] = r === 'ok'; }
    return out;
  }
  // ms > 0: report rests of the pointer over the window titled `title`; 0: stop. Answers 'on' or 'off'.
  async setHover(ms, title = 'EscapeFromTarkov') {
    if (!(ms > 0) && !this.proc) return 'off';
    const reply = await this.request(['HOVER', Math.max(0, Math.round(ms || 0)), title].join('\t'));
    if (!reply.startsWith('HOVER')) throw new Error(reply.split('\t')[1] || reply);
    return reply.split('\t')[1];
  }
  async popup(x, y, text, ms = 4000) {
    const clean = String(text).replace(/[\t\r\n]+/g, ' ').slice(0, 300);
    // Sent as UTF-8 in base64: the helper reads its input in the console's code page, which turned ₽ into
    // garbage in the popup (the user, Dec 18).
    const b64 = Buffer.from(clean, 'utf8').toString('base64');
    const reply = await this.request(['POPUP', Math.round(x), Math.round(y), b64, Math.round(ms)].join('\t'), 10000);
    if (!reply.startsWith('POPUP_OK')) throw new Error(reply.split('\t')[1] || reply);
    const [, handle, shown, drawn, byTitle, rouble] = reply.split('\t');
    return { handle: Number(handle) || null, visible: shown ? shown === 'visible' : null, drawn: drawn ? drawn === 'drawn' : null, byTitle: Number(byTitle) || null, rouble: rouble ? rouble === 'rouble' : null };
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
    this.hotkeys = { capture: this.hotkey, lootCheck: { label: '', status: 'off', error: null }, lootScan: { label: '', status: 'off', error: null } };
    this.hover = { status: 'off', ms: 0, error: null };
    this.hoverTitle = process.env.TF_GAME_WINDOW || 'EscapeFromTarkov';
    this.lastHoverAt = 0;
    if (helper) helper.on('pressed', id => this.onHotkey(id));
    if (helper) helper.on('rested', at => this.onRest(at));
  }
  get supported() { return !!this.helper; }
  async capture({ which = 'game', source = 'button', sound = false, purpose = null } = {}) {
    if (!this.helper) throw new Error('Screen capture works on Windows only. Drop or paste a picture instead.');
    const { id, file } = this.store.newPath(which === 'cursor' ? 'bmp' : 'png');
    const t0 = Date.now();
    const info = await this.helper.capture(which, file, { sound });
    // What the picture is for (quest list, stash, loot check or loot scan); the screenshot hotkey leaves it to the app window.
    if (purpose) (this.purposes ||= new Map()).set(id, purpose);
    (this.sources ||= new Map()).set(id, source);
    const item = { id, at: Date.now(), took: Date.now() - t0, source, screen: info.picked, size: info.size, purpose };
    if (info.cursor) Object.assign(item, { cursor: info.cursor, screenCursor: info.screenCursor, screenSize: info.screenSize });
    this.emit('captured', item);
    return item;
  }
  // 1: plain screenshot, 2: check the item under the mouse, 3: scan the whole screen for loot.
  async onHotkey(id = 1) {
    try {
      if (id === 2) await this.capture({ which: 'cursor', source: 'hotkey', purpose: 'loot-check' });
      else if (id === 3) await this.capture({ which: this.which || 'game', source: 'hotkey', purpose: 'loot-scan' });
      else await this.capture({ which: this.which || 'game', source: 'hotkey', sound: true });
    } catch (err) { this.emit('failed', err); }
  }
  // The pointer rested over the game: check the item under it, like the check key, at most every 1.5 s.
  async onRest() {
    if (this.hover.status !== 'on' || this.resting || Date.now() - this.lastHoverAt < 1500) return;
    this.resting = true;
    try { this.lastHoverAt = Date.now(); await this.capture({ which: 'cursor', source: 'hover', purpose: 'loot-check' }); }
    catch (err) { this.emit('failed', err); }
    finally { this.resting = false; }
  }
  // ms: how long the pointer rests before the check, 0 for off.
  async configureHover(ms) {
    const want = Math.max(0, Math.round(Number(ms) || 0));
    if (!this.helper) { this.hover = { status: want ? 'unsupported' : 'off', ms: want, error: want ? 'The hover check works on Windows only.' : null }; return this.hover; }
    try { this.hover = { status: await this.helper.setHover(want, this.hoverTitle), ms: want, error: null }; }
    catch (err) { this.hover = { status: 'error', ms: want, error: err.message }; }
    return this.hover;
  }
  async popup(x, y, text, ms) {
    if (!this.helper) throw new Error('The popup works on Windows only.');
    return this.helper.popup(x, y, text, ms);
  }
  // Applies the hotkeys and monitor setting. Returns the screenshot hotkey status; all three are in this.hotkeys.
  async configure({ captureHotkey = '', captureScreen = 'game', lootCheckHotkey = '', lootScanHotkey = '' } = {}) {
    this.which = captureScreen || 'game';
    const wanted = { capture: [1, captureHotkey], lootCheck: [2, lootCheckHotkey], lootScan: [3, lootScanHotkey] };
    const out = {}, keys = {}, used = new Map();
    for (const [name, [id, text]] of Object.entries(wanted)) {
      let hk;
      try { hk = parseHotkey(text); }
      catch (err) { out[name] = { label: text, status: 'invalid', error: err.message }; continue; }
      if (!hk) { out[name] = { label: '', status: 'off', error: null }; continue; }
      if (!this.helper) { out[name] = { label: hk.label, status: 'unsupported', error: 'Hotkeys work on Windows only.' }; continue; }
      const combo = `${hk.mods}:${hk.vk}`;
      if (used.has(combo)) { out[name] = { label: hk.label, status: 'taken', error: `${hk.label} is already set for another hotkey here. Pick another key.` }; continue; }
      used.set(combo, name);
      keys[id] = hk;
      out[name] = { label: hk.label, status: 'pending', error: null };
    }
    if (this.helper && (Object.keys(keys).length || this.helper.proc)) {
      try {
        const res = await this.helper.setHotkeys(keys);
        for (const [name, [id]] of Object.entries(wanted)) {
          if (out[name].status !== 'pending') continue;
          out[name] = res[id] ? { label: out[name].label, status: 'on', error: null }
            : { label: out[name].label, status: 'taken', error: `${out[name].label} is already used by another program. Pick another key.` };
        }
      } catch (err) {
        for (const name of Object.keys(wanted)) if (out[name].status === 'pending') out[name] = { label: out[name].label, status: 'error', error: err.message };
      }
    }
    this.hotkeys = out;
    this.hotkey = out.capture;
    return this.hotkey;
  }
  stop() { this.helper?.stop(); }
}

module.exports = { parseHotkey, CaptureStore, WindowsHelper, Capturer, HELPER_PS1 };
