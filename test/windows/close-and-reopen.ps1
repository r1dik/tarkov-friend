# Closing the app's window ends the app, and starting it again always works. With the real exe and Edge.
# Usage: pwsh close-and-reopen.ps1 <TarkovFriend.exe> [an older version's exe]
# Without an older exe, parts 6 and 7 (an older version hands over to this one) are left out.
# -Part close or console runs half of it.
param([string]$Exe, [string]$OldExe, [string]$Part = 'all')
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:RUNNER_TEMP 'tf-close'
New-Item -ItemType Directory -Force "$root\data", "$root\app", "$root\shots" | Out-Null
$env:TF_DATA_DIR = "$root\data"; $env:PORT = '7395'
$base = 'http://localhost:7395'
# The build machine's Edge has never been opened: skip its welcome page.
New-Item -Force 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' | Out-Null
Set-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Edge' HideFirstRunExperience 1 -Type DWord

Add-Type -Namespace TF -Name W -MemberDefinition @'
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern System.IntPtr FindWindowEx(System.IntPtr p, System.IntPtr a, string c, string t);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int m);
[DllImport("user32.dll")] static extern bool IsWindowVisible(System.IntPtr h);
[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);
[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(System.IntPtr h);
// Visible black windows: the classic console and Windows Terminal.
public static int Consoles() {
  int n = 0; foreach (string c in new[] { "ConsoleWindowClass", "CASCADIA_HOSTING_WINDOW_CLASS" }) { System.IntPtr h = System.IntPtr.Zero;
    while ((h = FindWindowEx(System.IntPtr.Zero, h, c, null)) != System.IntPtr.Zero) if (IsWindowVisible(h)) n++; }
  return n; }
public static System.IntPtr Box(string title) { return FindWindowEx(System.IntPtr.Zero, System.IntPtr.Zero, "#32770", title); }
public static bool Shown(string title) { System.IntPtr h = Box(title); return h != System.IntPtr.Zero && IsWindowVisible(h); }
public static string Says(System.IntPtr box) { var t = new System.Text.StringBuilder(1024); GetWindowText(FindWindowEx(box, System.IntPtr.Zero, "Static", null), t, 1024); System.IntPtr a = FindWindowEx(box, System.IntPtr.Zero, "Static", null); System.IntPtr b = FindWindowEx(box, a, "Static", null); GetWindowText(b, t, 1024); return t.ToString(); }
public static System.Collections.Generic.List<string> All() {
  var r = new System.Collections.Generic.List<string>(); System.IntPtr h = System.IntPtr.Zero;
  while ((h = FindWindowEx(System.IntPtr.Zero, h, "Chrome_WidgetWin_1", null)) != System.IntPtr.Zero) {
    if (!IsWindowVisible(h)) continue; var t = new System.Text.StringBuilder(256); GetWindowText(h, t, 256); r.Add(h.ToInt64() + "|" + t); }
  return r; }
'@
function Windows { @([TF.W]::All() | Where-Object { $_ -match '\|Tarkov Friend' } | ForEach-Object { [IntPtr][long]($_ -split '\|')[0] }) }
function CloseWindow($h) { [void][TF.W]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
function Apps { @(Get-CimInstance Win32_Process -Filter "Name LIKE 'TarkovFriend%'") }
function Helpers { @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'capture-helper' }) }
function Until($secs, [scriptblock]$what) { $sw = [Diagnostics.Stopwatch]::StartNew(); while ($sw.Elapsed.TotalSeconds -lt $secs) { try { if (& $what) { return [math]::Round($sw.Elapsed.TotalSeconds, 1) } } catch {}; Start-Sleep -Milliseconds 250 }; return $null }
function Live { @((Invoke-RestMethod "$base/api/pages" -TimeoutSec 3).pages | Where-Object { $_.live -and $_.app }).Count }
function Fail($text) {
  Write-Host "Windows: $([TF.W]::All() -join ' ; ')"; try { Write-Host "Pages: $((Invoke-RestMethod "$base/api/pages" -TimeoutSec 3) | ConvertTo-Json -Compress -Depth 4)" } catch { Write-Host "Pages: $_" }
  Apps | ForEach-Object { Write-Host "App: $($_.ProcessId) $($_.CommandLine)" }
  Get-Content "$root\*.txt" -ErrorAction SilentlyContinue | Write-Host
  throw $text
}
function Open($count = 1) { $s = Until 60 { (Live) -eq $count -and (Windows).Count -eq $count }; if ($null -eq $s) { Fail "the app's window did not open and connect" }; $s }
function Ended($secs = 25) { $s = Until $secs { (Apps).Count -eq 0 -and (Helpers).Count -eq 0 }; if ($null -eq $s) { Fail "still running after the window closed: $((Apps).Count) app, $((Helpers).Count) helper" }; $s }
$n = 0
function Run($path, $arguments = @()) { $script:n++; $a = @{ FilePath = $path; PassThru = $true; RedirectStandardOutput = "$root\out$n.txt"; RedirectStandardError = "$root\err$n.txt" }; if ($arguments.Count) { $a.ArgumentList = $arguments }; $p = Start-Process @a; $null = $p.Handle; $p }
function Send($path, $body = '{}') { Invoke-RestMethod -Method Post "$base$path" -Body $body }
function AppWindowAnswer {
  $i = [Diagnostics.ProcessStartInfo]::new('powershell.exe', "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$root\data\capture-helper.ps1`"")
  $i.RedirectStandardInput = $true; $i.RedirectStandardOutput = $true; $i.UseShellExecute = $false
  $p = [Diagnostics.Process]::Start($i); $p.StandardInput.WriteLine('APPWINDOW'); $p.StandardInput.WriteLine('QUIT'); $o = $p.StandardOutput.ReadToEnd(); $p.WaitForExit(); ($o -split "`r?`n" | Where-Object { $_ -match '^APPWINDOW' }) -replace '^APPWINDOW\t', ''
}

# A window left by an earlier check in the same job.
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

if ($Part -ne 'console') {
Write-Host '1. Start, turn a hotkey on, close the window'
$p = Run $Exe
Write-Host "   window open and connected after $(Open) s"
$set = Send '/api/settings' (@{ captureHotkey = 'Ctrl+Shift+F9'; screenshotsPath = "$root\shots" } | ConvertTo-Json)
if ($set.hotkey.status -ne 'on' -or (Helpers).Count -ne 1) { Fail 'the helper did not start' }
Set-Content "$root\shots\keep-me.png" 'x'
Start-Sleep -Seconds 1
$shot = "$root\shots\2026-12-27[10-00]_1.00, 2.00, 3.00_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png"
[IO.File]::WriteAllText($shot, 'x')
if ($null -eq (Until 20 { (Invoke-RestMethod "$base/api/bootstrap").state.position })) { Fail 'the screenshot was not seen' }
CloseWindow (Windows)[0]
Write-Host "   app and helper gone after $(Ended) s, exit code $($p.ExitCode)"
if ($p.ExitCode -ne 0) { Fail 'it ended with an error' }
if ([IO.File]::Exists($shot) -or -not (Test-Path "$root\shots\keep-me.png")) { Fail 'the game screenshot clean-up on closing went wrong' }
Write-Host "   the game's screenshot was cleaned up, the other picture was left; Windows says the window is: $(AppWindowAnswer)"

Write-Host '2. Start again, and once more while it runs'
$p = Run $Exe
Write-Host "   window open after $(Open) s"
$p2 = Run $Exe
if (-not $p2.WaitForExit(20000)) { Fail 'the second start did not leave' }
Write-Host "   second start left with code $($p2.ExitCode); two windows after $(Open 2) s, still one app: $((Apps).Count -eq 1)"
if ($p.HasExited) { Fail 'the first copy ended' }
foreach ($h in Windows) { [void][TF.W]::ShowWindow($h, 6) }
Start-Sleep -Seconds 15
Write-Host "   minimised for 15 s: running $(-not $p.HasExited), Windows says the window is: $(AppWindowAnswer)"
if ($p.HasExited) { Fail 'ended while minimised' }
CloseWindow (Windows)[0]
Start-Sleep -Seconds 12
if ($p.HasExited -or (Windows).Count -ne 1) { Fail 'ended with a window still open' }
Write-Host '   one of two windows closed: still running'
CloseWindow (Windows)[0]
Write-Host "   the last one closed: gone after $(Ended) s"

Write-Host '3. The browser dies without a word'
$p = Run $Exe; $null = Open
Get-Process msedge | Stop-Process -Force -ErrorAction SilentlyContinue
Write-Host "   gone after $(Ended 60) s"

Write-Host '4. A copy that hangs'
$p = Run $Exe; $null = Open
[void][TF.W]::NtSuspendProcess($p.Handle)
Get-Process msedge | Stop-Process -Force -ErrorAction SilentlyContinue
$p2 = Run $Exe
Write-Host "   new copy's window open after $(Open) s, the hanging one is gone: $($p.HasExited)"
if (-not $p.HasExited) { Fail 'the hanging copy is still there' }
CloseWindow (Windows)[0]; $null = Ended

Write-Host '5. The port belongs to another program'
$other = Start-Process node -ArgumentList '-e', '"require(''http'').createServer((q,r)=>r.end(''hi'')).listen(7395,''127.0.0.1'')"' -PassThru
Start-Sleep -Seconds 2
$p = Run $Exe
$base = 'http://localhost:7396'
Write-Host "   window open on the next port after $(Open) s, the other program is untouched: $(-not $other.HasExited)"
CloseWindow (Windows)[0]; $null = Ended
Stop-Process $other; $base = 'http://localhost:7395'

if ($OldExe) {
Write-Host '6. An older version: its window closed, then this version started'
Copy-Item $OldExe "$root\app\TarkovFriend.exe"
$old = Run "$root\app\TarkovFriend.exe"
if ($null -eq (Until 60 { (Windows).Count -eq 1 -and (Invoke-RestMethod "$base/api/version").version })) { Fail 'the old version did not open' }
Start-Sleep -Seconds 3
CloseWindow (Windows)[0]
Start-Sleep -Seconds 15
Write-Host "   the old version keeps running (up to v0.44 it did): $(-not $old.HasExited)"
$p = Run $Exe
Write-Host "   this version's window open after $(Open) s, the old one is gone: $($old.HasExited)"
if (-not $old.HasExited) { Fail 'the old version is still there' }
CloseWindow (Windows)[0]
Write-Host "   closed: gone after $(Ended) s"
} else { Write-Host '6 and 7 left out: no older version given' }

$srv = Start-Process node -ArgumentList "test\windows\fake-release-server.js 7394 `"$Exe`"" -PassThru
$env:TF_UPDATE_API = 'http://localhost:7394/latest'
if ($OldExe) {
Write-Host '7. The older version updates itself to this version, then the window is closed'
$old = Run "$root\app\TarkovFriend.exe"
if ($null -eq (Until 60 { (Windows).Count -eq 1 -and (Invoke-RestMethod "$base/api/version").version })) { Fail 'the old version did not open' }
Start-Sleep -Seconds 5
$was = (Invoke-RestMethod "$base/api/version").version
$u = Send '/api/update/check'; if (-not $u.available) { Fail 'no update found' }
$null = Send '/api/update/install'
Write-Host "   $was updated; its window reloaded into the new version after $(Open) s, now $((Invoke-RestMethod "$base/api/version").version)"
Write-Host "   started as: $((Apps).CommandLine -join ' ; ')"
Start-Sleep -Seconds 70
if ((Apps).Count -ne 1 -or (Windows).Count -ne 1) { Fail 'did not stay open after the update' }
CloseWindow (Windows)[0]
Write-Host "   closed: gone after $(Ended) s"
} else { Copy-Item $Exe "$root\app\TarkovFriend.exe" }
$p = Run "$root\app\TarkovFriend.exe"
Write-Host "   opened again after $(Open) s"
Write-Host '8. This version updates itself, then the window is closed'
$first = (Apps)[0].ProcessId
$null = Send '/api/update/check'; $null = Send '/api/update/install'
if ($null -eq (Until 60 { (Apps).Count -eq 1 -and (Apps)[0].ProcessId -ne $first -and (Live) -eq 1 })) { Fail 'did not come back after updating' }
Write-Host "   back with $((Windows).Count) window"
CloseWindow (Windows)[0]
Write-Host "   closed: gone after $(Ended) s"
Stop-Process $srv

Write-Host '9. During a raid (made-up logs): reload, a crashed page, then closing the window'
node -e "const { FakeGame } = require('./test/helpers/raid.js'); const g = new FakeGame(process.argv[1]), t = Date.now(); g.launch(t - 90e3).loading(t - 60e3, 'bigmap', 'AB12CD').started(t - 30e3);" "$root\game"
$p = Run $Exe; $null = Open
$null = Send '/api/settings' (@{ logsPath = "$root\game\Logs"; captureHotkey = '' } | ConvertTo-Json)
if ($null -eq (Until 30 { $r = (Invoke-RestMethod "$base/api/bootstrap").state.raid; $r -and $r.live })) { Fail 'the raid was not seen' }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Namespace TF -Name F -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);'
function Reload { [void][TF.F]::SetForegroundWindow((Windows)[0]); Start-Sleep -Milliseconds 500; [System.Windows.Forms.SendKeys]::SendWait('{F5}') }
Reload
$s = Until 10 { @((Invoke-RestMethod "$base/api/pages").pages | Where-Object { $_.closed }).Count -ge 1 }
Start-Sleep -Seconds 30
Write-Host "   reloaded (old page said it closed: $($null -ne $s)); 30 s later running: $(-not $p.HasExited), pages connected: $(Live)"
if ($p.HasExited -or (Live) -ne 1) { Fail 'a reload during a raid ended the app' }
Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" | Where-Object { $_.CommandLine -match '--type=renderer' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
if ($null -eq (Until 10 { (Live) -eq 0 })) { Fail 'the page did not crash' }
Start-Sleep -Seconds 60
Write-Host "   page crashed, window still open: 60 s later running: $(-not $p.HasExited); windows: $([TF.W]::All() -join ' ; ')"
if ($p.HasExited) { Fail 'the app ended during a raid with its window open' }
# A crashed page's window doesn't take a close from outside, so it's reloaded first, as a person would.
for ($i = 0; $i -lt 3 -and (Live) -ne 1; $i++) { Reload; $null = Until 8 { (Live) -eq 1 } }
if ((Live) -ne 1) { Fail 'the crashed page did not come back' }
Write-Host '   crashed page reloaded: connected again'
CloseWindow (Windows)[0]
Write-Host "   window closed during the raid: gone after $(Ended 90) s, exit code $($p.ExitCode)"
}

if ($Part -ne 'close') {
# Fresh settings: part 9's made-up raid is still going in the others, and closing takes longer during one.
$env:TF_DATA_DIR = "$root\data2"
Write-Host '10. No black window'
$none = [TF.W]::Consoles()
Copy-Item $Exe "$root\app\TarkovFriend.exe" -Force
# Started without anything redirected, so a console would show.
$p = Start-Process "$root\app\TarkovFriend.exe" -PassThru; $null = $p.Handle
$most = 0; $null = Until 60 { $script:most = [math]::Max($script:most, [TF.W]::Consoles()); (Live) -eq 1 }
$null = Open
$null = Send '/api/settings' '{"captureHotkey":"Ctrl+Shift+F9"}'
for ($i = 0; $i -lt 60; $i++) { $most = [math]::Max($most, [TF.W]::Consoles()); Start-Sleep -Milliseconds 50 }
Write-Host "   black windows: $none before, $most at most while it started and turned a hotkey on"
if ($most -gt $none) { Fail 'a black window showed' }
Write-Host "   app.log has $(@(Get-Content "$root\data2\app.log").Count) lines"
CloseWindow (Windows)[0]; $null = Ended
# The check itself has to see a black window when there is one.
$black = Start-Process cmd.exe -ArgumentList '/k' -PassThru; $null = $black.Handle
$s = Until 30 { [TF.W]::Consoles() -gt $none }
Write-Host "   the same check finds a real one: $($null -ne $s)"
if ($null -eq $s) { Write-Host '::warning::the check for black windows could not see a real one' }
Stop-Process $black -Force; $null = Until 15 { [TF.W]::Consoles() -le $none }

Write-Host '11. start.bat'
$none = [TF.W]::Consoles()
Start-Process start.bat
Write-Host "   window open after $(Open) s"
Start-Sleep -Seconds 2
$node = @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -match 'server\.js' })
Write-Host "   black windows left: $([TF.W]::Consoles() - $none), app processes: $($node.Count)"
if ([TF.W]::Consoles() -gt $none) { Fail 'the batch window stayed' }
CloseWindow (Windows)[0]
if ($null -eq (Until 25 { -not (Get-Process -Id $node[0].ProcessId -ErrorAction SilentlyContinue) })) { Fail 'still running after the window closed' }
Write-Host '   window closed: ended'

Write-Host '12. A start that fails says so'
Set-Content "$root\not-a-folder" 'x'
$env:TF_DATA_DIR = "$root\not-a-folder"
$p = Start-Process "$root\app\TarkovFriend.exe" -PassThru; $null = $p.Handle
$s = Until 30 { [TF.W]::Shown('Tarkov Friend') }
if ($null -eq $s) { Fail "no message (there but hidden: $([TF.W]::Box('Tarkov Friend') -ne [IntPtr]::Zero))" }
Write-Host "   message after $s s: $([TF.W]::Says([TF.W]::Box('Tarkov Friend')) -replace '\s+', ' ')"
CloseWindow ([TF.W]::Box('Tarkov Friend'))
if (-not $p.WaitForExit(10000)) { Fail 'the failed start stayed' }
Write-Host "   closed: gone, exit code $($p.ExitCode)"
}
Write-Host 'All good.'
