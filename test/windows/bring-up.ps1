# A screenshot in the game brings the app's window up, on a real Windows: the real exe with its Edge window, a window
# that stands in for the game on the left half of the screen, another one that covers the app, and made-up screenshots.
# The game must stay the active window all along.
# Usage: pwsh bring-up.ps1 -Exe <TarkovFriend.exe>
param([string]$Exe)
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$root = Join-Path $env:RUNNER_TEMP 'tf-up'
New-Item -ItemType Directory -Force "$root\data", "$root\game" | Out-Null
$env:TF_DATA_DIR = "$root\data"; $env:PORT = '7393'
$base = 'http://localhost:7393'; $lost = "$root\lost.txt"
New-Item -Force 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' | Out-Null
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' HideFirstRunExperience 1 -Type DWord
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type -Namespace TF -Name U -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DM { [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; public short sv, dv, size, extra; public int fields, x, y, orient, fixedOut; public short color, duplex, yres, tt, collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string form; public short log; public int bpp, w, h, flags, freq, a, b, c, d, e, f, g, i; }
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int EnumDisplaySettings(string d, int n, ref DM m);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DM m, int f);
public static string Bigger(int w, int h) { DM m = new DM(); m.size = (short)Marshal.SizeOf(typeof(DM)); if (EnumDisplaySettings(null, -1, ref m) == 0) return "no display settings"; string was = m.w + "x" + m.h; m.w = w; m.h = h; m.fields = 0x180000; return was + ", asked for " + w + "x" + h + ": " + ChangeDisplaySettings(ref m, 0); }
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c, string t);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern System.IntPtr FindWindowEx(System.IntPtr p, System.IntPtr a, string c, string t);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int m);
[DllImport("user32.dll")] static extern bool IsWindowVisible(System.IntPtr h);
[DllImport("user32.dll")] static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, System.IntPtr x);
// Windows lets a program hand the active window over only now and then; with Alt down it always does.
public static bool Front(System.IntPtr h) {
  for (int i = 0; i < 10 && GetForegroundWindow() != h; i++) {
    keybd_event(0x12, 0, 0, System.IntPtr.Zero); SetForegroundWindow(h); keybd_event(0x12, 0, 2, System.IntPtr.Zero); System.Threading.Thread.Sleep(100);
  }
  return GetForegroundWindow() == h; }
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[DllImport("user32.dll")] public static extern int GetWindowLong(System.IntPtr h, int i);
[DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr h, System.IntPtr a, int x, int y, int w, int hh, uint f);
[StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
[StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
[DllImport("user32.dll")] static extern bool GetWindowRect(System.IntPtr h, out R r);
[DllImport("user32.dll")] static extern System.IntPtr WindowFromPoint(P p);
[DllImport("user32.dll")] static extern System.IntPtr GetAncestor(System.IntPtr h, uint f);
public static string Place(System.IntPtr h) { R r; GetWindowRect(h, out r); return r.L + "," + r.T + "," + (r.Rt - r.L) + "," + (r.B - r.T); }
public static System.IntPtr At(int x, int y) { P p; p.X = x; p.Y = y; return GetAncestor(WindowFromPoint(p), 2); }
public static System.IntPtr App() { System.IntPtr h = System.IntPtr.Zero;
  while ((h = FindWindowEx(System.IntPtr.Zero, h, "Chrome_WidgetWin_1", null)) != System.IntPtr.Zero) { var t = new System.Text.StringBuilder(256); GetWindowText(h, t, 256); if (IsWindowVisible(h) && t.ToString().StartsWith("Tarkov Friend")) return h; }
  return System.IntPtr.Zero; }
'@
$zero = [IntPtr]::Zero
Write-Host "Screen: $([TF.U]::Bigger(1920, 1080))"
function State { (Invoke-RestMethod "$base/api/bootstrap" -TimeoutSec 5).state }
function Until($secs, [scriptblock]$what) { $sw = [Diagnostics.Stopwatch]::StartNew(); while ($sw.Elapsed.TotalSeconds -lt $secs) { try { if (& $what) { return [math]::Round($sw.Elapsed.TotalSeconds, 1) } } catch {}; Start-Sleep -Milliseconds 50 }; return $null }
function Game($js) { node -e "const { FakeGame } = require(process.argv[1]); const g = new FakeGame(process.argv[2]); $js" "$repo\test\helpers\raid.js" "$root\game"; if ($LASTEXITCODE) { throw 'the made-up game failed' } }
function Picture($name) {
  $b = New-Object System.Drawing.Bitmap(1920, 1080); $g = [System.Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(0, 0, 0, 0, $b.Size)
  $s = New-Object System.Drawing.Bitmap($b, 960, 540); $m = New-Object System.IO.MemoryStream; $s.Save($m, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  Write-Host "TABSHOT $name $([Convert]::ToBase64String($m.ToArray()))"
}
function Name($h) { if ($h -eq $app) { 'the app' } elseif ($h -eq $game) { 'the game' } elseif ($h -eq $cover) { 'the cover' } else { "another window ($h)" } }
$bad = @()
function Check($ok, $what) { Write-Host "$(if ($ok) { 'ok  ' } else { 'FAIL' }) $what"; if (-not $ok) { $script:bad += $what } }
$again = "[g.dir, g.app, g.note] = require('fs').readFileSync(process.argv[2] + '/dir.txt', 'utf8').split('\n');"
$n = 0
# Everything as in a raid: the game active, nothing lost yet. Then a screenshot, and up to 5 s for $want.
function Shot([scriptblock]$want) {
  # By way of the cover, so that the game goes on top of whatever was moved over it.
  [void][TF.U]::Front($cover); Start-Sleep -Milliseconds 200; [void][TF.U]::Front($game); Start-Sleep -Milliseconds 400
  Check ([TF.U]::GetForegroundWindow() -eq $game) "   before: the game is active, the app's side shows $(Name ([TF.U]::At(1400, 500)))"
  Set-Content $lost ''; $script:n++
  Game "$again g.n = $n; g.shot(Date.now(), [$(100 + $n * 10), 1, 40], 90);"
  $s = Until 5 $want
  Start-Sleep -Milliseconds 800
  Check ([TF.U]::GetForegroundWindow() -eq $game -and -not (Get-Content $lost | Where-Object { $_ })) "   the game stayed active ($(Name ([TF.U]::GetForegroundWindow())), lost it: $(@(Get-Content $lost | Where-Object { $_ }).Count) times)"
  $s
}
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
$fake = "$repo\test\windows\fake-game-window.ps1"
$ps = @()
$ps += Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$fake`" -At 0,0,960,1040 -Lost `"$lost`"" -PassThru -WindowStyle Hidden
Game "g.launch(Date.now()); require('fs').writeFileSync(process.argv[2] + '/dir.txt', g.dir + '\n' + g.app + '\n' + g.note);"
Set-Content "$root\data\settings.json" (@{ logsPath = "$root\game\Logs"; screenshotsPath = "$root\game\Screenshots" } | ConvertTo-Json)
$ps += Start-Process $Exe -PassThru
try {
  if ($null -eq (Until 60 { [TF.U]::App() -ne $zero -and (Invoke-RestMethod "$base/api/pages").pages.live })) { throw 'the app did not open' }
  $app = [TF.U]::App(); $game = [TF.U]::FindWindow([NullString]::Value, 'EscapeFromTarkov')
  [void][TF.U]::SetWindowPos($app, $zero, 960, 0, 960, 1040, 0x4); Start-Sleep -Seconds 1
  $place = [TF.U]::Place($app)
  $ps += Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$fake`" -At 970,10,900,1000 -Title Cover" -PassThru -WindowStyle Hidden
  if ($null -eq (Until 20 { ($script:cover = [TF.U]::FindWindow([NullString]::Value, 'Cover')) -ne $zero })) { throw 'the cover did not open' }
  [void][TF.U]::Front($cover)
  Game "$again g.loading(Date.now(), 'bigmap', 'UPUPU1').started(Date.now());"
  if ($null -eq (Until 30 { (State).raid.live })) { throw 'the raid did not start' }
  Start-Sleep -Seconds 6

  Write-Host '1. Behind another window'
  Check ([TF.U]::At(1400, 500) -eq $cover) "   the app is covered at first"
  Picture 'up-1-before'
  $s = Shot { [TF.U]::At(1400, 500) -eq $app }
  Check ($null -ne $s) "   the app came up ($s s with making the picture)"
  Check ([TF.U]::Place($app) -eq $place) "   in its own place ($([TF.U]::Place($app)))"
  Check (([TF.U]::GetWindowLong($app, -20) -band 8) -eq 0) '   and isn''t kept on top of everything after that'
  Picture 'up-1-after'
  [void][TF.U]::Front($cover); Start-Sleep -Milliseconds 500
  Check ([TF.U]::At(1400, 500) -eq $cover) '   another window can go over it again'

  Write-Host '2. Minimised'
  [void][TF.U]::ShowWindow($app, 6); Start-Sleep -Seconds 1
  Check ([TF.U]::IsIconic($app)) '   minimised'
  $s = Shot { -not [TF.U]::IsIconic($app) -and [TF.U]::At(1400, 500) -eq $app }
  Check ($null -ne $s) "   back up ($s s)"
  Check ([TF.U]::Place($app) -eq $place) "   in its own place ($([TF.U]::Place($app)), was $place)"
  Picture 'up-2-after'

  Write-Host '3. Over the game: it stays where it is'
  [void][TF.U]::SetWindowPos($app, $zero, 300, 0, 960, 1040, 0x4)
  $s = Shot { (State).bringUp -eq 'over-game' }
  Check ($null -ne $s) "   the app says so"
  Check ([TF.U]::At(500, 500) -eq $game) "   the game isn't covered ($(Name ([TF.U]::At(500, 500))))"
  [void][TF.U]::ShowWindow($app, 6); Start-Sleep -Seconds 1
  $s = Shot { $false }
  Check ([TF.U]::IsIconic($app)) '   nor when minimised there'
  [void][TF.U]::ShowWindow($app, 9); [void][TF.U]::SetWindowPos($app, $zero, 960, 0, 960, 1040, 0x4); Start-Sleep -Milliseconds 500

  Write-Host '4. He keeps the app on top himself'
  [void][TF.U]::SetWindowPos($app, [IntPtr]::new(-1), 0, 0, 0, 0, 0x13)
  $null = Shot { (State).bringUp -eq 'up' }
  Check (([TF.U]::GetWindowLong($app, -20) -band 8) -ne 0) '   still so'
  [void][TF.U]::SetWindowPos($app, [IntPtr]::new(-2), 0, 0, 0, 0, 0x13)

  Write-Host '5. Minimised from filling the screen, with the game off this screen'
  [void][TF.U]::SetWindowPos($game, $zero, -3000, 0, 960, 1040, 0x4)
  [void][TF.U]::ShowWindow($app, 3); Start-Sleep -Milliseconds 700; $full = [TF.U]::Place($app)
  [void][TF.U]::ShowWindow($app, 6); Start-Sleep -Seconds 1
  $s = Shot { [TF.U]::At(1400, 500) -eq $app }
  Check ($null -ne $s) "   back up ($s s)"
  Check ([TF.U]::Place($app) -eq $full) "   filling the screen again ($([TF.U]::Place($app)))"
  Picture 'up-5-after'
  [void][TF.U]::SetWindowPos($game, $zero, 0, 0, 960, 1040, 0x4)

  Write-Host '6. The hideout after the raid'
  [void][TF.U]::ShowWindow($app, 9); [void][TF.U]::SetWindowPos($app, $zero, 960, 0, 960, 1040, 0x4)
  Game "$again g.over(Date.now(), 'bigmap', 'UPUPU1');"
  $null = Until 15 { (State).raid.ended }
  Start-Sleep -Seconds 2; [void][TF.U]::Front($cover); Start-Sleep -Milliseconds 300
  $null = Shot { $false }
  Check ([TF.U]::At(1400, 500) -eq $cover) "   a picture after the raid leaves it covered ($(Name ([TF.U]::At(1400, 500))))"
  Get-Content "$root\data\app.log" | Where-Object { $_ -match 'window' } | ForEach-Object { Write-Host "app.log: $_" }
} catch { Get-Content "$root\data\app.log" -ErrorAction SilentlyContinue | Select-Object -Last 30 | Write-Host; throw }
finally {
  $ps | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  [void][TF.U]::Bigger(1024, 768)
}
if ($bad.Count) { throw "$($bad.Count) failed: $($bad -join ' | ')" }
Write-Host 'Bringing the window up OK'
