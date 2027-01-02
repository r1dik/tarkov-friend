# Ctrl+1 as the loot check key, the way the app is used: pressed in the box on the Loot tab, kept over a restart,
# then pressed with another window in front. With the real exe and Chrome.
# Usage: pwsh loot-key.ps1 -Exe <TarkovFriend.exe>
param([string]$Exe)
$ErrorActionPreference = 'Stop'
$env:TF_DATA_DIR = Join-Path $env:RUNNER_TEMP 'tf-key'; $env:PORT = '7394'
$base = 'http://localhost:7394'
function Up { for ($i = 0; $i -lt 60; $i++) { try { return Invoke-RestMethod "$base/api/version" -TimeoutSec 3 } catch { Start-Sleep -Milliseconds 500 } }; throw 'the app did not start' }
function Pictures { @((Invoke-RestMethod "$base/api/captures").items | Where-Object { $_.purpose -eq 'loot-check' }).Count }
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
$game = Start-Process powershell.exe -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File test\windows\fake-game-window.ps1' -PassThru
$p = Start-Process $Exe -ArgumentList '--no-open' -PassThru
try {
  [void](Up)
  node test/browser-hotkeys.js $base $chrome
  if ($LASTEXITCODE -ne 0) { throw 'Ctrl+1 pressed in the box did not turn on' }
  Stop-Process -Id $p.Id; $p.WaitForExit()
  Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'capture-helper' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  $p = Start-Process $Exe -ArgumentList '--no-open' -PassThru
  [void](Up)
  for ($i = 0; $i -lt 60; $i++) { $k = (Invoke-RestMethod "$base/api/captures").hotkeys.lootCheck; if ($k.status -notin 'off', 'pending') { break }; Start-Sleep -Milliseconds 500 }
  Write-Host "After a restart: $($k.label) is $($k.status) $($k.error)"
  if ($k.label -ne 'Ctrl+1' -or $k.status -ne 'on') { throw 'Ctrl+1 is not on after a restart' }
  Add-Type -AssemblyName System.Windows.Forms
  $before = Pictures
  [System.Windows.Forms.SendKeys]::SendWait('^1')
  for ($i = 0; $i -lt 20 -and (Pictures) -eq $before; $i++) { Start-Sleep -Milliseconds 250 }
  Write-Host "Pictures of the item under the mouse after pressing Ctrl+1: $((Pictures) - $before)"
  if ((Pictures) -ne $before + 1) { throw 'pressing Ctrl+1 took no picture' }
} finally {
  Stop-Process -Id $p.Id, $game.Id -ErrorAction SilentlyContinue
}
