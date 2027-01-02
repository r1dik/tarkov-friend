# The loot check that runs by itself, from end to end on a real Windows: the real exe set to 0.4 s, a window that looks
# like the game and puts an item's name box up 0.6 s after the mouse gets there, the app's page open in Edge to read the
# pictures, and the price note by the mouse. The mouse goes back and forth between two items; the note may only ever
# name the one it's on. (The user, Dec 28: 0.4 s mistook a lot of items, 1 s was fine.)
# -OldExe: does the same with an older version first and only says what came out.
# Usage: pwsh loot-rest.ps1 -Exe <TarkovFriend.exe> [-OldExe <exe>]
param([string]$Exe, [string]$OldExe = '')
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$root = Join-Path $env:RUNNER_TEMP 'tf-rest'
New-Item -ItemType Directory -Force "$root\data" | Out-Null
$env:TF_DATA_DIR = "$root\data"; $env:PORT = '7393'
$base = 'http://localhost:7393'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace TF -Name X -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DM { [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dev; public short sv, dv, size, extra; public int fields, x, y, orient, fixedOut; public short color, duplex, yres, tt, collate; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string form; public short log; public int bpp, w, h, flags, freq, a, b, c, d, e, f, g, i; }
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int EnumDisplaySettings(string d, int n, ref DM m);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DM m, int f);
public static string Bigger(int w, int h) { DM m = new DM(); m.size = (short)Marshal.SizeOf(typeof(DM)); if (EnumDisplaySettings(null, -1, ref m) == 0) return "no display settings"; string was = m.w + "x" + m.h; m.w = w; m.h = h; m.fields = 0x180000; return was + ", asked for " + w + "x" + h + ": " + ChangeDisplaySettings(ref m, 0); }
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern System.IntPtr FindWindow(string c, string t);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern System.IntPtr FindWindowEx(System.IntPtr p, System.IntPtr a, string c, string t);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern System.IntPtr SendMessage(System.IntPtr h, int m, System.IntPtr w, System.Text.StringBuilder l);
[DllImport("user32.dll")] static extern bool IsWindowVisible(System.IntPtr h);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
public static string Note() { System.IntPtr h = FindWindow(null, "TarkovFriendPopup"); if (h == System.IntPtr.Zero || !IsWindowVisible(h)) return ""; System.IntPtr l = FindWindowEx(h, System.IntPtr.Zero, null, null); var s = new System.Text.StringBuilder(500); SendMessage(l, 13, (System.IntPtr)500, s); return s.ToString().Split('\r', '\n')[0]; }
'@
[void][TF.X]::SetProcessDPIAware()
Write-Host "Screen: $([TF.X]::Bigger(1920, 1080))"
function Point-At($x, $y) { [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($x, $y) }
# Every name the note shows for $secs, with when it came up.
function Watch-Note($secs, $until = '') {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $last = $null; $seen = @()
  while ($sw.Elapsed.TotalSeconds -lt $secs) {
    $n = [TF.X]::Note()
    if ($n -ne $last) { $seen += [pscustomobject]@{ at = [math]::Round($sw.Elapsed.TotalSeconds, 2); name = $n }; $last = $n }
    if ($until -and $n -eq $until) { break }
    Start-Sleep -Milliseconds 30
  }
  return $seen
}
$cord = 'Paracord'
function Run($exe, $title, [bool]$must) {
  Write-Host "== $title"
  $app = Start-Process $exe -ArgumentList '--no-open' -PassThru
  $edge = $null; $game = $null; $bad = @()
  try {
    for ($i = 0; ; $i++) { try { [void](Invoke-RestMethod "$base/api/version" -TimeoutSec 3); break } catch { if ($i -gt 60) { throw 'the app did not start' }; Start-Sleep -Milliseconds 500 } }
    $found = @((Invoke-RestMethod "$base/api/flea/search?mode=regular&q=$([uri]::EscapeDataString('26x75mm'))").results | ForEach-Object { $_.item }); $names = $found.name
    $flare = @($names | Where-Object { $_ -match 'green' })[0]
    if (-not $flare) { throw "no green flare among: $($names -join ' / ')" }
    # Left: Paracord. Right: the flare, so its price note lies to the right of the Paracord.
    $items = "191,114,700,500,$cord;44,114,830,500,$flare"
    $game = Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$repo\test\windows\fake-loot-window.ps1`" -Picture `"$repo\test\fixtures\loot-tooltip-4k.png`" -Items `"$items`"" -PassThru
    [void](Invoke-RestMethod -Method Post "$base/api/settings" -Body '{"lootHover":true,"lootHoverMs":400,"lootPopup":true}')
    $edge = Start-Process msedge -ArgumentList "--headless=new --no-first-run --user-data-dir=`"$root\edge`" $base/" -PassThru
    Start-Sleep -Seconds 6
    $w = [TF.X]::FindWindow([NullString]::Value, 'EscapeFromTarkov'); [void][TF.X]::SetForegroundWindow($w); Start-Sleep -Milliseconds 500
    Write-Host "Game window in front: $([TF.X]::GetForegroundWindow() -eq $w)"
    # The first check waits for the item pictures from tarkov.dev; keep pointing until one comes back.
    $sw = [Diagnostics.Stopwatch]::StartNew(); $ready = $false
    while (-not $ready -and $sw.Elapsed.TotalSeconds -lt $(if ($must) { 300 } else { 100 })) { Point-At 855 545; $ready = [bool](Watch-Note 4 | Where-Object name); if (-not $ready) { Point-At 1200 900; Start-Sleep -Milliseconds 700 } }
    Write-Host "First price note after $([math]::Round($sw.Elapsed.TotalSeconds)) s: $([TF.X]::Note())"
    if ($must -and -not $ready) { throw 'no price note came up' }
    # The flare's price comes late, with the mouse already on the item beside it: it may not show there, nor be read as
    # that item's name. (By its number: PowerShell takes 2 s over the name localhost.)
    $id = ($found | Where-Object name -eq $flare | Select-Object -First 1).id
    foreach ($round in 1..3) {
      Point-At 1200 900; Start-Sleep -Seconds 1
      Point-At 722 548
      [void](Invoke-RestMethod -Method Post 'http://127.0.0.1:7393/api/loot/value' -Body (@{ mode = 'regular'; items = @(@{ id = $id; count = 1 }); popupAt = @{ x = 853; y = 547 } } | ConvertTo-Json -Depth 4))
      $seen = @(Watch-Note 3)
      Write-Host ("The flare's price late, on {0}: {1}" -f $cord, (($seen | ForEach-Object { "$($_.at)s '$($_.name)'" }) -join ', '))
      if (@($seen | Where-Object name -eq $flare) -or -not ($seen | Where-Object name -eq $cord)) { $bad += "$cord named $flare beside its note" }
    }
    if (-not $must) { return }
    Point-At 1200 900; Start-Sleep -Milliseconds 700
    foreach ($round in 1..4) {
      foreach ($stop in @(@(725, 545, $cord), @(853, 547, $flare))) {
        Point-At $stop[0] $stop[1]
        $seen = @(Watch-Note 2.2)
        $new = @($seen | Where-Object { $_.name -and $_.at -gt 0.35 })
        Write-Host ("On {0}: {1}" -f $stop[2], (($seen | ForEach-Object { "$($_.at)s '$($_.name)'" }) -join ', '))
        if (-not ($new | Where-Object name -eq $stop[2])) { $bad += "no note for $($stop[2])" }
        foreach ($n in $new) { if ($n.name -ne $stop[2]) { $bad += "$($stop[2]) named $($n.name)" } }
      }
    }
    Write-Host "Wrong or missing: $(if ($bad) { $bad -join '; ' } else { 'none' })"
    [void](Invoke-RestMethod -Method Post "$base/api/settings" -Body '{"lootHover":false}')
    Start-Sleep -Seconds 1
    $left = @(Get-ChildItem "$root\data\temp-captures" -Filter 'cap-*' -ErrorAction SilentlyContinue).Count
    Write-Host "Pictures left: $left"
    if ($must -and $left) { throw 'pictures were left behind' }
    if ($must -and $bad) { throw "the check at rest went wrong: $($bad -join '; ')" }
  } finally {
    foreach ($p in $app, $game) { if ($p) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } }
    Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'capture-helper' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
  }
}
try {
  if ($OldExe) { try { Run $OldExe 'an older version' $false } catch { Write-Host "older version: $_" } }
  Run $Exe 'this version' $true
} finally { [void][TF.X]::Bigger(1024, 768) }
