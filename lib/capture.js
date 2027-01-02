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
// The raid's extract list: while the server says a raid is on, a thread copies a thin strip off the top right of the
// game's window a few times a second and looks for the flat green bar the game draws over the list. No key is read.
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
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int max);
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
  // rest: "x,y" where the pointer came to rest, for the check that runs by itself; no picture is taken once it has
  // moved on, or the game's window isn't in front.
  public static string Capture(string which, string path, string rest) {
    Screen s = null;
    string picked = "primary";
    if (which == "cursor") {
      Point c = Cursor.Position;
      if (!string.IsNullOrEmpty(rest)) {
        string[] at = rest.Split(',');
        if (Math.Abs(c.X - int.Parse(at[0])) > 4 || Math.Abs(c.Y - int.Parse(at[1])) > 4) return "moved";
        IntPtr game = FindWindow(null, hoverTitle);
        if (game == IntPtr.Zero || GetForegroundWindow() != game) return "moved";
      }
      pictureOver = GetForegroundWindow();
      picturePointer = PointerShows();
      HidePopup();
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
    if (which == "extracts") return CaptureList(path);
    if (which == "endscreen") return CaptureEnd(path);
    HidePopup();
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

  // The app's own window (minimised counts), or zero. Goes through browser windows only, by their titles, the one
  // highest on the screen first. A page that couldn't load or crashed may be titled by its address: that counts as
  // the window being open, but there's no map in it to bring up.
  static IntPtr FindApp(bool withMap) {
    IntPtr h = IntPtr.Zero;
    while ((h = FindWindowEx(IntPtr.Zero, h, "Chrome_WidgetWin_1", null)) != IntPtr.Zero) {
      if (!IsWindowVisible(h)) continue;
      var t = new System.Text.StringBuilder(256);
      GetWindowText(h, t, 256);
      string s = t.ToString();
      if (s.StartsWith("Tarkov Friend", StringComparison.Ordinal) || (!withMap && s.StartsWith("localhost", StringComparison.Ordinal))) return h;
    }
    return IntPtr.Zero;
  }
  public static bool AppWindow() { return FindApp(false) != IntPtr.Zero; }

  // ---- Bringing the app's window up when he takes a screenshot in the game (the user, Dec 28).
  // It goes above the other windows without being made the active one, so the game keeps the mouse and the keyboard.
  // Only the app's own window is moved. Where it would lie over the game it stays as it is.
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint flags);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr h, ref PLACEMENT p);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITOR i);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [StructLayout(LayoutKind.Sequential)]
  struct PLACEMENT { public int length, flags, showCmd, minX, minY, maxX, maxY; public RECT normal; }
  [StructLayout(LayoutKind.Sequential)]
  struct MONITOR { public int size; public RECT all, work; public int flags; }
  static Rectangle Box(RECT r) { return Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom); }
  // The monitor a window is on, or was on before it was minimised. No window: the main monitor.
  static MONITOR MonitorOf(IntPtr h) { MONITOR m = new MONITOR(); m.size = Marshal.SizeOf(typeof(MONITOR)); GetMonitorInfo(MonitorFromWindow(h, h == IntPtr.Zero ? 1u : 2u), ref m); return m; }

  // Answers "up", "front" (it's the window he's in), "over-game", "none" or "hung".
  public static string RaiseApp(string title) {
    // Real pixels on every monitor, or two monitors scaled differently could seem to overlap (Windows 10 and later).
    IntPtr dpi = IntPtr.Zero;
    try { dpi = SetThreadDpiAwarenessContext(new IntPtr(-3)); } catch (EntryPointNotFoundException) { }
    try { return Raise(title); }
    finally { if (dpi != IntPtr.Zero) SetThreadDpiAwarenessContext(dpi); }
  }
  static string Raise(string title) {
    IntPtr app = FindApp(true);
    if (app == IntPtr.Zero) return "none";
    bool small = IsIconic(app), full = false;
    if (!small && GetForegroundWindow() == app) return "front";
    if (IsHungAppWindow(app)) return "hung";
    RECT r;
    GetWindowRect(app, out r);
    Rectangle at = Box(r);
    if (small) {
      // Where it comes back to: its own place (counted from the main monitor's free area), or its whole monitor.
      PLACEMENT p = new PLACEMENT(); p.length = Marshal.SizeOf(typeof(PLACEMENT));
      GetWindowPlacement(app, ref p);
      full = (p.flags & 2) != 0;
      MONITOR main = MonitorOf(IntPtr.Zero);
      at = full ? Box(MonitorOf(app).work) : Box(p.normal);
      if (!full) at.Offset(main.work.Left - main.all.Left, main.work.Top - main.all.Top);
    }
    IntPtr game = FindWindow(null, title);
    if (game != IntPtr.Zero && IsWindowVisible(game) && !IsIconic(game)) {
      RECT g;
      Point o = new Point(0, 0);
      if (GetClientRect(game, out g) && ClientToScreen(game, ref o)) {
        // A window that fills its monitor hangs a few pixels over the next one.
        Rectangle both = Rectangle.Intersect(at, new Rectangle(o.X, o.Y, g.Right, g.Bottom));
        if (both.Width > 24 && both.Height > 24) return "over-game";
      }
    }
    const uint STAY = 0x1 | 0x2 | 0x10; // same size, same place, not made active
    if (small) {
      ShowWindow(app, 4); // back from the taskbar, not made active
      // One that filled its monitor comes back that way; if it's ever at its smaller size, it's made to fill it.
      if (full && !IsZoomed(app)) SetWindowPos(app, IntPtr.Zero, at.X, at.Y, at.Width, at.Height, 0x4 | 0x10);
    }
    // Windows keeps a window that isn't active from going on top, but not one that is always on top. So it's that for
    // a moment, unless he keeps it that way himself.
    bool pinned = (GetWindowLong(app, -20) & 0x8) != 0;
    SetWindowPos(app, pinned ? IntPtr.Zero : new IntPtr(-1), 0, 0, 0, 0, STAY);
    if (!pinned) SetWindowPos(app, new IntPtr(-2), 0, 0, 0, 0, STAY);
    return "up";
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
  static string hoverTitle = "EscapeFromTarkov";
  public static string StartHover(int ms, string title) {
    StopHover();
    if (ms <= 0) return "off";
    hoverTitle = title;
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
        // Where the rest started, not where the pointer is now: moving away from there is what ends the rest.
        Console.Out.WriteLine("RESTED\t" + last.X + "," + last.Y); Console.Out.Flush();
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

  // ---- The raid's extract list (the user, Dec 27: press O and the app takes a picture of it).
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref Point p);
  static string listTitle = "EscapeFromTarkov";
  // The part of the screen the game's picture fills, or an empty box when its window isn't there.
  static Rectangle GameArea() {
    IntPtr h = FindWindow(null, listTitle);
    RECT r;
    Point p = new Point(0, 0);
    if (h == IntPtr.Zero || !GetClientRect(h, out r) || !ClientToScreen(h, ref p)) return Rectangle.Empty;
    return new Rectangle(p.X, p.Y, r.Right - r.Left, r.Bottom - r.Top);
  }
  // Looks for the bar over the list in the top right corner: a long run of one flat green on at least two lines.
  static bool FindListBar(Rectangle area, out Rectangle bar) {
    bar = Rectangle.Empty;
    if (area.Width < 640 || area.Height < 400) return false;
    int w = Math.Min(area.Width, (int)(area.Height * 0.6)), h = Math.Max(24, (int)(area.Height * 0.07)), left = area.Right - w;
    int[] px = new int[w * h];
    using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb)) {
      using (Graphics g = Graphics.FromImage(bmp)) g.CopyFromScreen(left, area.Top, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
      BitmapData d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
      try { for (int y = 0; y < h; y++) Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), px, y * w, w); }
      finally { bmp.UnlockBits(d); }
    }
    int need = (int)(area.Height * 0.2), lines = 0;
    for (int y = 0; y < h; y += 2) {
      int from = -1, r = 0, gr = 0, b = 0;
      for (int x = 0; x <= w; x++) {
        int c = x < w ? px[y * w + x] : 0, cr = (c >> 16) & 255, cg = (c >> 8) & 255, cb = c & 255;
        if (x < w && from >= 0 && Math.Abs(cr - r) <= 18 && Math.Abs(cg - gr) <= 18 && Math.Abs(cb - b) <= 18) continue;
        if (from >= 0 && x - from >= need) {
          Rectangle run = new Rectangle(left + from, area.Top + y, x - from, 2);
          bar = lines == 0 ? run : Rectangle.Union(bar, run);
          lines++;
        }
        from = x < w && cg >= 90 && cg - cr >= 30 && cg - cb >= 25 ? x : -1;
        r = cr; gr = cg; b = cb;
      }
    }
    return lines >= 2;
  }
  // The bar and everything under it, from the bar's left edge to the game's right edge.
  static string CaptureList(string path) {
    Rectangle area = GameArea(), bar;
    if (!FindListBar(area, out bar)) return "nolist";
    int left = Math.Max(area.Left, bar.Left - area.Height / 100), w = area.Right - left, h = area.Height;
    string tmp = path + ".tmp";
    using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
      using (Graphics g = Graphics.FromImage(bmp)) g.CopyFromScreen(left, area.Top, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
      bmp.Save(tmp, ImageFormat.Bmp);
    }
    System.IO.File.Move(tmp, path);
    return "extracts\t" + w + "x" + h;
  }
  // ---- The end-of-raid screens (the user, Dec 28: read the level off them).
  // Looks for the title "RAID ENDED" at the top middle: does the white there rise and fall as END_TITLE in raidlevel.js?
  const string EndTitle = "000000382344530345354302492108422238100000573333206622227303822225503933332047222264000000";
  static bool FindEndScreen(Rectangle area) {
    if (area.Width < 640 || area.Height < 400) return false;
    int H = area.Height, n = EndTitle.Length, w = (int)Math.Round(H * 0.25), h = (int)Math.Round(H * 66 / 2160.0);
    int left = area.Left + (int)Math.Round(area.Width / 2.0 - H * 0.125), top = area.Top + (int)Math.Round(H * 46 / 2160.0);
    int[] line = new int[w];
    double[] white = new double[n];
    int[] cells = new int[n];
    using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb)) {
      using (Graphics g = Graphics.FromImage(bmp)) g.CopyFromScreen(left, top, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
      BitmapData d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
      try {
        for (int y = 0; y < h; y++) {
          Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), line, 0, w);
          for (int x = 0; x < w; x++) {
            int v = Math.Min((line[x] >> 16) & 255, Math.Min((line[x] >> 8) & 255, line[x] & 255));
            white[x * n / w] += Math.Min(1.0, Math.Max(0.0, (v - 100) / 120.0)); cells[x * n / w]++;
          }
        }
      } finally { bmp.UnlockBits(d); }
    }
    double most = 0;
    for (int i = 0; i < n; i++) { white[i] /= Math.Max(1, cells[i]); most = Math.Max(most, white[i]); }
    if (most <= 0.3) return false;
    for (int by = -1; by <= 1; by++) {
      double ma = 0, mb = 0, ab = 0, aa = 0, bb = 0;
      double[] t = new double[n];
      for (int i = 0; i < n; i++) { t[i] = i + by >= 0 && i + by < n ? EndTitle[i + by] - '0' : 0; ma += white[i] / n; mb += t[i] / n; }
      for (int i = 0; i < n; i++) { ab += (white[i] - ma) * (t[i] - mb); aa += (white[i] - ma) * (white[i] - ma); bb += (t[i] - mb) * (t[i] - mb); }
      if (aa > 0 && ab / Math.Sqrt(aa * bb) > 0.85) return true;
    }
    return false;
  }
  // The top quarter of the game's picture: the title and the level, not the names further down.
  static string CaptureEnd(string path) {
    Rectangle area = GameArea();
    if (!FindEndScreen(area)) return "noend";
    int w = area.Width, h = (int)Math.Round(area.Height * 0.25);
    string tmp = path + ".tmp";
    using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
      using (Graphics g = Graphics.FromImage(bmp)) g.CopyFromScreen(area.Left, area.Top, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
      bmp.Save(tmp, ImageFormat.Bmp);
    }
    System.IO.File.Move(tmp, path);
    return "endscreen\t" + w + "x" + h;
  }

  // Looks at the game's picture every ms milliseconds, only while the game's window is in front, and less often if a
  // look turns out slow on this PC. Says "<word> 1" when what it looks for comes up and "<word> 0" when it's gone.
  class Watch {
    readonly string word; readonly Func<Rectangle, bool> find;
    Thread thread; volatile bool on; int looks; double cost;
    public Watch(string word, Func<Rectangle, bool> find) { this.word = word; this.find = find; }
    public string Set(int ms) {
      string was = "\t" + looks + "\t" + (looks > 0 ? (cost / looks).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) : "0");
      on = false;
      if (thread != null && thread.IsAlive) thread.Join(4000);
      thread = null;
      if (ms <= 0) return "off" + was;
      on = true; looks = 0; cost = 0;
      thread = new Thread(() => {
        bool shown = false; int misses = 0; double slow = 0;
        while (on) {
          Thread.Sleep(slow > 25 ? Math.Max(ms, 1200) : ms);
          bool now = false;
          try {
            IntPtr game = FindWindow(null, listTitle);
            if (game != IntPtr.Zero && GetForegroundWindow() == game) {
              System.Diagnostics.Stopwatch t = System.Diagnostics.Stopwatch.StartNew();
              now = find(GameArea());
              double took = t.Elapsed.TotalMilliseconds;
              looks++; cost += took; slow = slow * 0.8 + took * 0.2;
            }
          } catch { /* the screen can't be copied just now (a locked PC, a mode change): look again */ }
          misses = now ? 0 : misses + 1;
          bool next = now || (shown && misses < 2);
          if (next == shown) continue;
          shown = next;
          Console.Out.WriteLine(word + "\t" + (shown ? "1" : "0")); Console.Out.Flush();
        }
      });
      thread.IsBackground = true;
      thread.Start();
      return "on" + was;
    }
  }
  static readonly Watch listWatch = new Watch("LIST", area => { Rectangle bar; return FindListBar(area, out bar); });
  static readonly Watch endWatch = new Watch("ENDSCREEN", area => FindEndScreen(area));
  public static string WatchList(int ms, string title) { if (title != "") listTitle = title; return listWatch.Set(ms); }
  public static string WatchEnd(int ms, string title) { if (title != "") listTitle = title; return endWatch.Set(ms); }

  // A small price note next to the mouse: its own window, always on top, never takes focus or
  // clicks, and goes as soon as the mouse moves. It is a separate window; nothing is drawn into the game.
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
  // What the note belongs to: where the pointer was, the window in front and whether the pointer showed at all. Once
  // one of them has changed the note goes, and a price that comes later than that never shows (the user, Jan 1: it
  // should go as soon as the mouse moves, and sometimes it got stuck).
  const int PopupSlack = 4; // pixels a resting hand may drift; the same as for a rest, so a move that ends one ends both
  static Point popupAt;
  static IntPtr popupOver, pictureOver;
  static bool popupPointer, picturePointer;
  static int popupMs;
  static readonly System.Diagnostics.Stopwatch popupUp = new System.Diagnostics.Stopwatch();
  [StructLayout(LayoutKind.Sequential)]
  struct CURSORINFO { public int size, flags; public IntPtr cursor; public int x, y; }
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO i);
  // The game hides the pointer when the inventory closes in a raid.
  static bool PointerShows() {
    CURSORINFO i = new CURSORINFO(); i.size = Marshal.SizeOf(typeof(CURSORINFO));
    return GetCursorInfo(ref i) && (i.flags & 1) != 0;
  }
  // Why the note has to go: "moved", "away" (another window is in front) or "closed" (the pointer is gone); or null.
  static string PopupOver(Point at, IntPtr over, bool pointer) {
    Point c = Cursor.Position;
    if (Math.Abs(c.X - at.X) > PopupSlack || Math.Abs(c.Y - at.Y) > PopupSlack) return "moved";
    IntPtr f = GetForegroundWindow(); // none for a moment while one window hands over to another
    if (over != IntPtr.Zero && f != IntPtr.Zero && f != over) return "away";
    return pointer && !PointerShows() ? "closed" : null;
  }
  static void EnsurePopup() {
    if (popup != null) return;
    ManualResetEvent ready = new ManualResetEvent(false);
    Thread t = new Thread(() => {
      popup = new Popup();
      IntPtr h = popup.Handle;
      popupTimer = new System.Windows.Forms.Timer();
      popupTimer.Interval = 15; // only while the note is up
      popupTimer.Tick += (o, e) => { if (popupUp.ElapsedMilliseconds >= popupMs || PopupOver(popupAt, popupOver, popupPointer) != null) { popupTimer.Stop(); popup.Hide(); } };
      ready.Set();
      Application.Run();
    });
    t.SetApartmentState(ApartmentState.STA);
    t.IsBackground = true;
    t.Priority = ThreadPriority.Highest; // a game that keeps every core busy mustn't hold the note up; it does next to nothing
    t.Start();
    ready.WaitOne(5000);
  }
  // A price note still up from the item before shows in a picture of the screen like everything else, and its first
  // line is an item's name: read there, it named the next item wrong. So it goes away before a picture is taken.
  [DllImport("dwmapi.dll")] static extern int DwmFlush();
  public static void HidePopup() {
    if (popup == null || !popup.IsHandleCreated) return;
    bool was = false;
    popup.Invoke((Action)(() => { was = popup.Visible; popupTimer.Stop(); popup.Hide(); }));
    if (!was) return;
    try { DwmFlush(); DwmFlush(); } catch { Thread.Sleep(40); } // until the screen is drawn without it
  }
  // from: "x,y" where the pointer came to rest, for the check that runs by itself; otherwise it's where the picture was taken.
  public static string ShowPopup(int x, int y, string body, int ms, string from) {
    EnsurePopup();
    if (popup == null || !popup.IsHandleCreated) return "ERROR\tthe popup window could not be made";
    string result = "";
    popup.Invoke((Action)(() => {
      string[] f = (from ?? "").Split(',');
      Point at = f.Length == 2 ? new Point(int.Parse(f[0]), int.Parse(f[1])) : new Point(x, y);
      IntPtr over = pictureOver != IntPtr.Zero ? pictureOver : GetForegroundWindow();
      // Too late: it doesn't show, and a note that is up by now is the next item's and stays.
      string late = PopupOver(at, over, picturePointer);
      if (late != null) { result = "POPUP_OK\t" + popup.Handle.ToInt64() + "\t" + late; return; }
      popupAt = at; popupOver = over; popupPointer = picturePointer; popupMs = Math.Max(500, ms);
      popup.text.Text = body.Replace("|", Environment.NewLine);
      Size sz = popup.text.PreferredSize;
      Rectangle sb = Screen.FromPoint(new Point(x, y)).Bounds;
      int px = Math.Min(x + 24, sb.Right - sz.Width - 4), py = Math.Min(y + 24, sb.Bottom - sz.Height - 4);
      popup.Bounds = new Rectangle(px, py, sz.Width, sz.Height);
      if (!popup.Visible) popup.Show();
      popupUp.Restart(); popupTimer.Start();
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
        $r = [TFCapture]::Capture($p[1], $p[2], $p[4])
        if ($p[3] -eq 'sound') { [System.Media.SystemSounds]::Asterisk.Play() }
        [Console]::Out.WriteLine("CAPTURED{{BT}}t" + $r)
      }
      'HOTKEYS' { [Console]::Out.WriteLine("HOTKEYS{{BT}}t" + [TFCapture]::StartHotkeys($p[1])) }
      'POPUP' { [Console]::Out.WriteLine([TFCapture]::ShowPopup([int]$p[1], [int]$p[2], [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[3])), [int]$p[4], $p[5])) }
      'APPWINDOW' { [Console]::Out.WriteLine("APPWINDOW{{BT}}t" + $(if ([TFCapture]::AppWindow()) { 'open' } else { 'none' })) }
      'RAISE' { [Console]::Out.WriteLine("RAISE{{BT}}t" + [TFCapture]::RaiseApp($p[1])) }
      'NOHOTKEY' { [TFCapture]::StopHotkey(); [Console]::Out.WriteLine('NOHOTKEY_OK') }
      'HOVER' { [Console]::Out.WriteLine("HOVER{{BT}}t" + [TFCapture]::StartHover([int]$p[1], $p[2])) }
      'WATCHLIST' { [Console]::Out.WriteLine("WATCHLIST{{BT}}t" + [TFCapture]::WatchList([int]$p[1], $p[2])) }
      'WATCHEND' { [Console]::Out.WriteLine("WATCHEND{{BT}}t" + [TFCapture]::WatchEnd([int]$p[1], $p[2])) }
      default { [Console]::Out.WriteLine("ERROR{{BT}}tunknown command") }
    }
  } catch {
    [Console]::Out.WriteLine("ERROR{{BT}}t" + ($_.Exception.Message -replace "\r?\n", ' '))
  }
  [Console]::Out.Flush()
}
[TFCapture]::HidePopup()
[TFCapture]::StopHotkey()
[TFCapture]::StopHover()
[void][TFCapture]::WatchList(0, '')
[void][TFCapture]::WatchEnd(0, '')
`.replace(/\{\{BT\}\}/g, '`');

// Talks to one long-lived PowerShell process, one request at a time.
// Lines from it: READY, CAPTURED, HOTKEYS, HOVER, POPUP_OK, APPWINDOW, RAISE, NOHOTKEY_OK, WATCHLIST, WATCHEND, ERROR, and PRESSED <id>, RESTED <x,y>, LIST <1|0> or
// ENDSCREEN <1|0> (any time).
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
          if (line.startsWith('LIST\t')) { this.emit('list', line.split('\t')[1] === '1'); continue; }
          if (line.startsWith('ENDSCREEN\t')) { this.emit('endscreen', line.split('\t')[1] === '1'); continue; }
          const w = this.waiting.shift();
          if (w) w(line); else this.log.warn?.(`capture helper: ${line}`);
        }
      });
      proc.stdin?.on?.('error', () => {}); // it went away by itself: its exit says so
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
  // rest: where the pointer rested; null comes back when it has moved on since.
  async capture(which, file, { sound = false, rest = null } = {}) {
    const reply = await this.request(['CAPTURE', which, file, sound ? 'sound' : '', ...(rest ? [`${rest.x},${rest.y}`] : [])].join('\t'));
    const [kind, a, b, c, d, e] = reply.split('\t');
    if (kind !== 'CAPTURED') throw new Error(kind === 'ERROR' ? a : `Unexpected reply: ${reply}`);
    if (['nolist', 'noend', 'moved'].includes(a)) return null; // the list, the screen or the pointer went away before the picture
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
  // ms > 0: say when the game's extract list comes up and goes, looking that often; 0: stop.
  // Answers { status: 'on' | 'off', looks, cost } with how the looks before this went (cost: ms for one).
  watchList(ms, title) { return this.watchFor('WATCHLIST', ms, title); }
  // The same for the end-of-raid screen with the level on it.
  watchEnd(ms, title) { return this.watchFor('WATCHEND', ms, title); }
  async watchFor(what, ms, title = 'EscapeFromTarkov') {
    if (!(ms > 0) && !this.proc) return { status: 'off', looks: 0, cost: 0 };
    const reply = await this.request([what, Math.max(0, Math.round(ms || 0)), title].join('\t'));
    const [kind, status, looks, cost] = reply.split('\t');
    if (kind !== what) throw new Error(status || reply);
    return { status, looks: Number(looks) || 0, cost: Number(cost) || 0 };
  }
  // from: where the pointer came to rest, if that isn't x, y. The note isn't shown once the pointer has left that spot,
  // and goes when it does. Answers visible and, when it isn't, over: 'moved', 'away' or 'closed'.
  async popup(x, y, text, ms = 4000, from = null) {
    const clean = String(text).replace(/[\t\r\n]+/g, ' ').slice(0, 500);
    // Sent as UTF-8 in base64: the helper reads its input in the console's code page, which turned ₽ into
    // garbage in the popup (the user, Dec 18).
    const b64 = Buffer.from(clean, 'utf8').toString('base64');
    const reply = await this.request(['POPUP', Math.round(x), Math.round(y), b64, Math.round(ms), ...(from ? [`${from.x},${from.y}`] : [])].join('\t'), 10000);
    if (!reply.startsWith('POPUP_OK')) throw new Error(reply.split('\t')[1] || reply);
    const [, handle, shown, drawn, byTitle, rouble] = reply.split('\t');
    return { handle: Number(handle) || null, visible: shown ? shown === 'visible' : null, over: ['moved', 'away', 'closed'].includes(shown) ? shown : null, drawn: drawn ? drawn === 'drawn' : null, byTitle: Number(byTitle) || null, rouble: rouble ? rouble === 'rouble' : null };
  }
  // true or false, or null when it can't be told.
  async appWindow() {
    const reply = (await this.request('APPWINDOW', 10000)).split('\t');
    return reply[0] === 'APPWINDOW' ? reply[1] === 'open' : null;
  }
  // Puts the app's window above the others, not made active. Answers 'up', 'front', 'over-game', 'none' or 'hung'.
  async raise(title = 'EscapeFromTarkov') {
    const reply = (await this.request(['RAISE', title].join('\t'), 10000)).split('\t');
    if (reply[0] !== 'RAISE') throw new Error(reply[1] || reply[0]);
    return reply[1];
  }
  stop() {
    const p = this.proc;
    if (!p || p === this.quitting) return; // a second QUIT would be a write to a closed pipe
    this.quitting = p;
    try { p.stdin.write('QUIT\n'); p.stdin.end(); } catch { /* closed */ }
    setTimeout(() => { try { p.kill(); } catch { /* gone */ } }, 1500).unref?.();
  }
}

// The check by itself, when the mouse rests: the game puts up its box with the item's name a moment after the
// pointer comes to rest, so a quick check's first picture can be too early for it (the user, Dec 28: 0.4 s mistook a
// lot of items, 1 s was fine). While the name isn't there and the pointer stays put, it looks again at these times.
const NAME_LOOKS_MS = [700, 1000, 1400];
const LOOK_GAP_MS = 700; // between one rest's first picture and the last picture before it
function nextLook(ms, rested) {
  const next = NAME_LOOKS_MS.find(t => t >= rested + 200);
  return next || (rested < ms + 200 ? ms + 400 : null); // the slowest setting gets one more look too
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
    this.rest = null; // where the pointer rests now: { id, at, since, looks, next }
    this.rests = 0;
    if (helper) helper.on('pressed', id => this.onHotkey(id));
    if (helper) helper.on('rested', at => this.onRest(at));
    if (helper) helper.on('list', shown => this.emit('list', shown));
    if (helper) helper.on('endscreen', shown => this.emit('endscreen', shown));
    if (helper) helper.on('exit', () => {
      if (this.watching) { this.watching = 0; this.emit('list', false); }
      if (this.watchingEnd) { this.watchingEnd = 0; this.emit('endscreen', false); }
    });
    this.watching = 0; this.watchingEnd = 0;
  }
  get supported() { return !!this.helper; }
  async capture({ which = 'game', source = 'button', sound = false, purpose = null, rest = null } = {}) {
    if (!this.helper) throw new Error('Screen capture works on Windows only. Drop or paste a picture instead.');
    const { id, file } = this.store.newPath(['cursor', 'extracts', 'endscreen'].includes(which) ? 'bmp' : 'png');
    const t0 = Date.now();
    const info = await this.helper.capture(which, file, { sound, rest: rest?.at });
    if (!info) return null;
    // What the picture is for (quest list, stash, loot check, loot scan or extract list); the screenshot hotkey leaves it to the app window.
    if (purpose) (this.purposes ||= new Map()).set(id, purpose);
    (this.sources ||= new Map()).set(id, source);
    const item = { id, at: Date.now(), took: Date.now() - t0, source, screen: info.picked, size: info.size, purpose };
    if (rest) Object.assign(item, { rest: rest.id, look: rest.looks, rested: rest.rested, more: rest.next != null });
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
  // The pointer rested over the game: check the item under it, like the check key. Right after another check it waits
  // its turn, and is dropped if the pointer moves on meanwhile.
  onRest(at) {
    if (this.hover.status !== 'on') return;
    this.rest = { id: ++this.rests, at, since: Date.now() - this.hover.ms, looks: 0, rested: 0, next: null };
    this.lookIn(this.rest, Math.max(0, this.lastHoverAt + LOOK_GAP_MS - Date.now()));
  }
  // The page read a picture of this rest and the item's name wasn't there yet: look again, if there's a look left.
  // Asked twice about one picture (the app open on a phone too), it looks once.
  lookAgain(id, look) {
    const r = this.rest;
    if (!r || r.id !== id || r.looks !== look || r.next == null) return false;
    const wait = r.next - (Date.now() - r.since);
    r.next = null;
    this.lookIn(r, Math.max(0, wait));
    return true;
  }
  lookIn(rest, wait) {
    clearTimeout(this.lookTimer);
    this.lookTimer = setTimeout(() => this.look(rest), wait);
    this.lookTimer.unref?.();
  }
  async look(rest) {
    if (this.hover.status !== 'on' || this.rest !== rest) return;
    this.lastHoverAt = Date.now();
    rest.looks++;
    rest.rested = this.lastHoverAt - rest.since;
    rest.next = nextLook(this.hover.ms, rest.rested);
    try { await this.capture({ which: 'cursor', source: 'hover', purpose: 'loot-check', rest }); }
    catch (err) { this.emit('failed', err); }
  }
  // ms: how long the pointer rests before the check, 0 for off.
  async configureHover(ms) {
    const want = Math.max(0, Math.round(Number(ms) || 0));
    if (!this.helper) { this.hover = { status: want ? 'unsupported' : 'off', ms: want, error: want ? 'The hover check works on Windows only.' : null }; return this.hover; }
    try { this.hover = { status: await this.helper.setHover(want, this.hoverTitle), ms: want, error: null }; }
    catch (err) { this.hover = { status: 'error', ms: want, error: err.message }; }
    return this.hover;
  }
  // Looks for the game's extract list every ms, 0 for off. 'list' events say when it comes up and goes.
  async watchList(ms) {
    if (!this.helper) return { status: ms ? 'unsupported' : 'off' };
    const r = await this.helper.watchList(ms, this.hoverTitle);
    this.watching = r.status === 'on' ? ms : 0;
    return r;
  }
  // The same for the end-of-raid screen, with 'endscreen' events.
  async watchEnd(ms) {
    if (!this.helper) return { status: ms ? 'unsupported' : 'off' };
    const r = await this.helper.watchEnd(ms, this.hoverTitle);
    this.watchingEnd = r.status === 'on' ? ms : 0;
    return r;
  }
  // Starts the helper ahead of time: the first start takes a second or two.
  warm() { return this.helper?.start?.(); }
  async raise() { return this.helper?.raise ? this.helper.raise(this.hoverTitle) : 'unsupported'; }
  // rest: the id of the rest this price is for, if the check ran by itself.
  async popup(x, y, text, ms, rest = null) {
    if (!this.helper) throw new Error('The popup works on Windows only.');
    return this.helper.popup(x, y, text, ms, rest != null && this.rest?.id === rest ? this.rest.at : null);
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
  // Stops the helper and waits for it, ending it if it hangs.
  async stopped(ms = 2000) {
    this.stop();
    const p = this.helper?.proc;
    if (!p) return;
    await Promise.race([new Promise(r => p.once('exit', r)), new Promise(r => setTimeout(r, ms))]);
    if (this.helper.proc) try { p.kill(); } catch { /* gone */ }
  }
}

module.exports = { nextLook, parseHotkey, CaptureStore, WindowsHelper, Capturer, HELPER_PS1 };
