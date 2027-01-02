# The raid's extract list, from end to end on a real Windows: the real exe, a window that looks like the game with the
# list in its corner, made-up game logs, and the app's page open in Edge to read the picture.
# Usage: pwsh extract-list.ps1 -Exe <TarkovFriend.exe>
param([string]$Exe)
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$root = Join-Path $env:RUNNER_TEMP 'tf-extracts'
New-Item -ItemType Directory -Force "$root\data", "$root\game", "$root\edge" | Out-Null
$env:TF_DATA_DIR = "$root\data"; $env:PORT = '7394'
$base = 'http://localhost:7394'; $when = "$root\list-is-up"
Add-Type -Namespace TF -Name X -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DM { [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; public short sv, dv, size, extra; public int fields, x, y, orient, fixedOut; public short color, duplex, yres, tt, collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string form; public short log; public int bpp, w, h, flags, freq, a, b, c, d, e, f, g, i; }
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int EnumDisplaySettings(string d, int n, ref DM m);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DM m, int f);
public static string Bigger(int w, int h) { DM m = new DM(); m.size = (short)Marshal.SizeOf(typeof(DM)); if (EnumDisplaySettings(null, -1, ref m) == 0) return "no display settings"; string was = m.w + "x" + m.h; m.w = w; m.h = h; m.fields = 0x180000; return was + ", asked for " + w + "x" + h + ": " + ChangeDisplaySettings(ref m, 0); }
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c, string t);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
'@
Write-Host "Screen: $([TF.X]::Bigger(1920, 1080))"
function State { (Invoke-RestMethod "$base/api/bootstrap" -TimeoutSec 5).state }
function Until($secs, [scriptblock]$what) { $sw = [Diagnostics.Stopwatch]::StartNew(); while ($sw.Elapsed.TotalSeconds -lt $secs) { try { if (& $what) { return [math]::Round($sw.Elapsed.TotalSeconds, 1) } } catch {}; Start-Sleep -Milliseconds 200 }; return $null }
function Game($js) { node -e "const { FakeGame } = require(process.argv[1]); const g = new FakeGame(process.argv[2]); $js" "$repo\test\helpers\raid.js" "$root\game"; if ($LASTEXITCODE) { throw 'the made-up game failed' } }
function Fail($text) { Get-Content "$root\data\app.log" -ErrorAction SilentlyContinue | Select-Object -Last 30 | Write-Host; try { Write-Host ((State).extracts | ConvertTo-Json -Compress -Depth 5) } catch {}; throw $text }

$game = Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$repo\test\windows\fake-game-window.ps1`" -List `"$repo\test\fixtures\extract-list-red.png`" -When `"$when`"" -PassThru
$app = Start-Process $Exe -ArgumentList '--no-open' -PassThru
if ($null -eq (Until 30 { State })) { throw 'the app did not start' }
Game "g.launch(Date.now(), 'PvpSeason'); require('fs').writeFileSync(process.argv[2] + '/dir.txt', g.dir + '\n' + g.app + '\n' + g.note);"
$again = "[g.dir, g.app, g.note] = require('fs').readFileSync(process.argv[2] + '/dir.txt', 'utf8').split('\n');"
Invoke-RestMethod -Method Post "$base/api/settings" -Body (@{ logsPath = "$root\game\Logs"; screenshotsPath = "$root\game\Screenshots" } | ConvertTo-Json) | Out-Null
$edge = Start-Process msedge -ArgumentList "--headless=new --no-first-run --user-data-dir=`"$root\edge`" $base/" -PassThru
Start-Sleep -Seconds 5
$w = [TF.X]::FindWindow([NullString]::Value, 'EscapeFromTarkov'); [void][TF.X]::SetForegroundWindow($w); Start-Sleep -Milliseconds 500
Write-Host "Game window in front: $([TF.X]::GetForegroundWindow() -eq $w)"
try {
  New-Item $when | Out-Null; Start-Sleep -Seconds 3
  if ((State).extracts.rows) { Fail 'the list was read outside a raid' }
  Remove-Item $when
  Game "$again g.loading(Date.now(), 'bigmap', 'WINEX1').started(Date.now());"
  $s = Until 20 { (State).extracts.watch.status -eq 'on' }
  if ($null -eq $s) { Fail 'the app did not start looking when the raid began' }
  Write-Host "Looking $s s after the raid began"
  Start-Sleep -Seconds 5
  if ((State).extracts.rows) { Fail 'something was read with no list on the screen' }
  New-Item $when | Out-Null
  $s = Until 30 { (State).extracts.rows.Count -ge 12 }
  $rows = @((State).extracts.rows | ForEach-Object { "$($_.label) $($_.number) $($_.name) $($_.state)$(if ($_.red) { " red: $($_.reason)" })$(if ($_.time) { " $($_.time)" })" })
  $rows | ForEach-Object { Write-Host "  $_" }
  if ($null -eq $s) { Fail 'the list was not read' }
  Write-Host "Read $s s after the list came up"
  $want = 'EXFIL 1 UN Dorms V-Ex none red: Hostile to UN Force|EXFIL 2 ZB-1013 none|EXFIL 3 ZB-1011 unknown|EXFIL 4 UN Checkpoint none red: Hostile to UN Force|EXFIL 5 Trailer Park none|EXFIL 6 Railroad to Reserve time 0:02:27|EXFIL 7 Railroad Passage (Flare) none|EXFIL 8 Gate Near Medblock none|TRANSIT 1 Transit to Reserve none|TRANSIT 2 Transit to Factory none|TRANSIT 3 Transit to Interchange none|TRANSIT 4 Transit to Shoreline none'
  if (($rows -join '|') -ne $want) { Fail 'the list was read wrong' }
  Remove-Item $when
  Start-Sleep -Seconds 8
  $left = @(Get-ChildItem "$root\data\temp-captures" -Filter 'cap-*').Count
  Write-Host "Pictures left: $left"
  if ($left) { Fail 'pictures were left behind' }
  Game "$again g.over(Date.now(), 'bigmap', 'WINEX1');"
  $s = Until 20 { $x = (State).extracts; $x.watch.status -eq 'off' -and -not $x.rows }
  if ($null -eq $s) { Fail 'the list stayed after the raid' }
  Write-Host "Gone $s s after the raid ended"
  Get-Content "$root\data\app.log" | Select-String 'extract list' | ForEach-Object { Write-Host "app.log: $_" }
} finally {
  Remove-Item $when -ErrorAction SilentlyContinue
  Stop-Process -Id $app.Id, $game.Id -ErrorAction SilentlyContinue
  Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  [void][TF.X]::Bigger(1024, 768)
}
