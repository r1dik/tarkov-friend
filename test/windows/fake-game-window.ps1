# Opens a plain window titled like the game, with quest names on it, so the
# capture test can check that the app finds the game's monitor and reads the screen.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object System.Windows.Forms.Form
$f.Text = 'EscapeFromTarkov'
$f.BackColor = [System.Drawing.Color]::FromArgb(20, 20, 20)
$f.WindowState = 'Maximized'
$f.TopMost = $true
$l = New-Object System.Windows.Forms.Label
$l.ForeColor = [System.Drawing.Color]::FromArgb(220, 220, 210)
$l.Font = New-Object System.Drawing.Font('Arial', 28)
$l.AutoSize = $true
$l.Location = New-Object System.Drawing.Point(80, 80)
$l.Text = "Debut`r`n`r`nShootout Picnic`r`n`r`nDelivery From the Past`r`n`r`nThe Punisher - Part 1"
$f.Controls.Add($l)
[System.Windows.Forms.Application]::Run($f)
