# The price note by the mouse goes as soon as the mouse moves, on a real Windows with the real exe and a window titled
# like the game (the user, Jan 1: "disappear as soon as i move the mouse? sometimes it gets stuck"). A price that comes
# after the mouse has moved never shows. Also: a resting hand doesn't end it, another window in front or a hidden
# pointer does, so does the app closing, and it never takes the mouse or the keyboard. Once more with every core busy.
# -OldExe: does the two main parts with an older version first and only says what came out.
# Usage: pwsh popup-moves.ps1 -Exe <TarkovFriend.exe> [-OldExe <exe>]
param([string]$Exe, [string]$OldExe = '')
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$root = Join-Path $env:RUNNER_TEMP 'tf-popup'
New-Item -ItemType Directory -Force "$root\data" | Out-Null
$env:TF_DATA_DIR = "$root\data"; $env:PORT = '7392'
$base = 'http://127.0.0.1:7392' # by its number: PowerShell takes 2 s over the name
$hide = "$root\no-pointer"; Remove-Item $hide -ErrorAction SilentlyContinue
Add-Type -TypeDefinition @'
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
public static class N {
  public struct P { public int X, Y; }
  public struct R { public int L, T, Rt, B; }
  [StructLayout(LayoutKind.Sequential)] public struct CI { public int size, flags; public IntPtr cursor; public int x, y; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CI i);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, int f, IntPtr e);
  // Windows lets a program change the window in front only if the last key or click was its own: a tap on Alt, then.
  public static bool ToFront(IntPtr h) { for (int i = 0; i < 10; i++) { if (GetForegroundWindow() == h) return true; if (i > 0) { keybd_event(0x12, 0, 0, IntPtr.Zero); keybd_event(0x12, 0, 2, IntPtr.Zero); } SetForegroundWindow(h); Thread.Sleep(200); } return GetForegroundWindow() == h; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("winmm.dll")] static extern int timeBeginPeriod(int ms);
  static N() { timeBeginPeriod(1); }
  static IntPtr Note() { return FindWindow(null, "TarkovFriendPopup"); }
  public static bool Up() { IntPtr h = Note(); return h != IntPtr.Zero && IsWindowVisible(h); }
  public static bool Pointer() { CI i = new CI(); i.size = Marshal.SizeOf(typeof(CI)); return GetCursorInfo(ref i) && (i.flags & 1) != 0; }
  // A machine with no mouse shows no pointer; with the keyboard standing in for one (MouseKeys) it does.
  [StructLayout(LayoutKind.Sequential)] struct MK { public int size, flags, max, time, ctrl, r1, r2; }
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(int a, int n, ref MK m, int f);
  public static bool MakePointer() { MK m = new MK(); m.size = Marshal.SizeOf(typeof(MK)); m.flags = 1 | 2 | 0x80; m.max = 40; m.time = 3000; return SystemParametersInfo(0x25, m.size, ref m, 0); }
  [DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, IntPtr e);
  public static int Flags() { CI i = new CI(); i.size = Marshal.SizeOf(typeof(CI)); return GetCursorInfo(ref i) ? i.flags : -1; }
  public static void To(int x, int y) { SetCursorPos(x, y); }
  // Milliseconds until the note is gone, or -1.
  public static double Gone(int max) { Stopwatch s = Stopwatch.StartNew(); while (s.ElapsedMilliseconds < max) { if (!Up()) return Math.Round(s.Elapsed.TotalMilliseconds, 1); Thread.Sleep(1); } return -1; }
  public static double MoveGone(int x, int y, int max) { SetCursorPos(x, y); return Gone(max); }
  // Milliseconds the note was up within the next ms.
  public static double UpFor(int ms) { Stopwatch s = Stopwatch.StartNew(); double up = 0, last = 0; while (s.ElapsedMilliseconds < ms) { double now = s.Elapsed.TotalMilliseconds; if (Up()) up += now - last; last = now; Thread.Sleep(1); } return Math.Round(up); }
  // A hand on the mouse: drifts up to d pixels around x, y. Says whether the note stayed all along.
  public static bool Rest(int x, int y, int d, int ms) { Random r = new Random(7); Stopwatch s = Stopwatch.StartNew(); while (s.ElapsedMilliseconds < ms) { SetCursorPos(x + r.Next(-d, d + 1), y + r.Next(-d, d + 1)); Thread.Sleep(8); if (!Up()) return false; } SetCursorPos(x, y); return true; }
  public static bool TakesClicks() { R r; IntPtr h = Note(); GetWindowRect(h, out r); P p; p.X = (r.L + r.Rt) / 2; p.Y = (r.T + r.B) / 2; return WindowFromPoint(p) == h; }
  static Thread[] busy; static volatile bool stop;
  public static int Busy(bool on) { if (!on) { stop = true; return 0; } stop = false; busy = new Thread[Environment.ProcessorCount * 2]; for (int i = 0; i < busy.Length; i++) { busy[i] = new Thread(() => { while (!stop) { } }); busy[i].IsBackground = true; busy[i].Start(); } Thread.CurrentThread.Priority = ThreadPriority.Highest; return busy.Length; }
}
'@
[void][N]::SetProcessDPIAware()
function Helper { Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'capture-helper' } }
function Price($x, $y, $rest = $null) {
  $at = @{ x = $x; y = $y }; if ($null -ne $rest) { $at.rest = $rest }
  (Invoke-RestMethod -Method Post "$base/api/loot/value" -Body (@{ mode = 'regular'; items = @(@{ id = '59faff1d86f7746c51718c9c'; count = 1 }); popupAt = $at } | ConvertTo-Json -Depth 4)).popup
}
function Set-App($json) { [void](Invoke-RestMethod -Method Post "$base/api/settings" -Body $json) }
function Front($title) { $w = [N]::FindWindow([NullString]::Value, $title); [N]::ToFront($w) }
$script:bad = @()
function Check([bool]$ok, $what) { Write-Host "$(if ($ok) { 'ok  ' } else { 'BAD ' }) $what"; if (-not $ok) { $script:bad += $what } }
# The check by itself rests the mouse at x, y; its picture is the last one.
function Rest-At($x, $y) {
  [N]::To(1000, 700); Start-Sleep -Milliseconds 900; $n = @((Invoke-RestMethod "$base/api/captures").items | Where-Object { $_.source -eq 'hover' }).Count
  [N]::To($x, $y)
  for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 50; if (@((Invoke-RestMethod "$base/api/captures").items | Where-Object { $_.source -eq 'hover' }).Count -gt $n) { return $true } }
  return $false
}
function Run($exe, $title, [bool]$must) {
  Write-Host "== $title"; $script:bad = @()
  $app = Start-Process $exe -ArgumentList '--no-open' -PassThru; $game = $null; $other = $null
  try {
    for ($i = 0; ; $i++) { try { [void](Invoke-RestMethod "$base/api/version" -TimeoutSec 3); break } catch { if ($i -gt 60) { throw 'the app did not start' }; Start-Sleep -Milliseconds 500 } }
    $game = Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$repo\test\windows\fake-game-window.ps1`" -NoPointer `"$hide`"" -PassThru
    $other = Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$repo\test\windows\fake-game-window.ps1`" -At 0,0,300,200 -Title OtherWindow" -PassThru
    Set-App '{"lootHover":false,"lootPopup":true}'
    Start-Sleep -Seconds 5
    Check (Front 'EscapeFromTarkov') 'the game window is in front'
    [N]::To(400, 300); [void](Price 400 300); Start-Sleep -Milliseconds 300 # the first one makes the window
    # Moved on with the note up.
    $ms = @(foreach ($i in 1..5) { [N]::To(400, 300); [void](Price 400 300); Start-Sleep -Milliseconds 250; if (-not [N]::Up()) { 'no note' } else { [N]::MoveGone(406 + 40 * $i, 300, 5000) }; Start-Sleep -Milliseconds 100 })
    Check (-not ($ms | Where-Object { $_ -is [string] -or $_ -lt 0 -or $_ -gt 100 })) "moved with the note up: gone after $($ms -join ', ') ms"
    # Moved on before the price came.
    [N]::To(700, 500); $said = Price 400 300; $up = [N]::UpFor(5000)
    Check ($up -eq 0) "price came after the mouse had moved: note up for $up ms ($said)"
    if (-not $must) { return }
    [N]::To(400, 300); [void](Price 400 300); Start-Sleep -Milliseconds 100
    Check ([N]::Rest(400, 300, 4, 1500)) 'a hand resting on the mouse, up to 4 pixels: the note stays'
    Check (-not [N]::TakesClicks()) 'clicks go through the note'
    Check ([N]::GetForegroundWindow() -eq [N]::FindWindow([NullString]::Value, 'EscapeFromTarkov')) 'the game window is still the active one'
    $said = Price 700 500; Check ([N]::Up() -and $said -match 'mouse had moved') "another item's price comes late: this note stays ($said)"
    $t = [N]::MoveGone(405, 300, 5000); Check ($t -ge 0 -and $t -le 100) "5 pixels: gone after $t ms"
    [N]::To(400, 300); [void](Price 400 300); $t = [N]::Gone(6000); Check ($t -gt 3500 -and $t -lt 4300) "mouse left alone: gone by itself after $t ms"
    # With the check by itself: the real picture, and the spot where the rest began.
    Set-App '{"lootHover":true,"lootHoverMs":400}'
    Check (Rest-At 400 300) 'resting the mouse takes a picture'
    [N]::To(400, 300); $said = Price 400 300; Check ($said -eq 'shown' -and [N]::Up()) "the note is up ($said)"
    Check (Front 'OtherWindow') 'another window comes to the front'; $t = [N]::Gone(100); Check ($t -ge 0) "the note is gone with it ($t)"
    $said = Price 400 300; Check (-not [N]::Up() -and $said -match 'another window') "a price that comes then: $said"
    Check (Front 'EscapeFromTarkov') 'the game window is in front again'
    if (-not [N]::Pointer()) { Write-Host "No pointer here; (flags $([N]::Flags())); asked for one: $([N]::MakePointer())"; [N]::To(1000, 700); foreach ($i in 1..5) { [N]::mouse_event(1, 2, 2, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 100 }; Write-Host "Now: $([N]::Flags())" }
    if ([N]::Pointer()) {
      [void](Rest-At 420 320); $said = Price 420 320; Check ($said -eq 'shown') "the note is up ($said)"
      Set-Content $hide 'x'; $t = [N]::Gone(1000); Check ($t -ge 0 -and -not [N]::Pointer()) "the game hides the pointer: gone after $t ms, the time to hide it included"
      $said = Price 420 320; Check (-not [N]::Up() -and $said -match 'inventory') "a price that comes then: $said"
      Remove-Item $hide; Start-Sleep -Milliseconds 300
    } else { Write-Host '::warning::This machine shows no mouse pointer, so hiding it was not tried' }
    Set-App '{"lootHover":false}'
    # Every core busy, like a raid.
    $n = [N]::Busy($true)
    try {
      $ms = @(foreach ($i in 1..8) { [N]::To(400, 300); [void](Price 400 300); Start-Sleep -Milliseconds 300; if (-not [N]::Up()) { 'no note' } else { [N]::MoveGone(440, 300 + 9 * $i, 5000) } })
    } finally { [void][N]::Busy($false) }
    Check (-not ($ms | Where-Object { $_ -is [string] -or $_ -lt 0 -or $_ -gt 250 })) "$n busy threads: gone after $($ms -join ', ') ms"
    # The app ends with the note up, without a goodbye.
    [N]::To(400, 300); [void](Price 400 300); Check ([N]::Up()) 'the note is up'
    Stop-Process -Id $app.Id -Force; $t = [N]::Gone(3500); Check ($t -ge 0 -and $t -lt 1000) "the app was killed: gone after $t ms"
    Start-Sleep -Seconds 3; Check (-not (Helper)) 'its helper has ended too'
  } finally {
    Remove-Item $hide -ErrorAction SilentlyContinue
    foreach ($p in $app, $game, $other) { if ($p) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
    Helper | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
  }
  if ($script:bad) { throw "the price note went wrong: $($script:bad -join '; ')" }
}
if ($OldExe) { try { Run $OldExe 'an older version' $false } catch { Write-Host "older version: $_" } }
Run $Exe 'this version' $true
