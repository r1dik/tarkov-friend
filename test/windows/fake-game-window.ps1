# Opens a plain window titled like the game, with quest names on it, so the
# capture test can check that the app finds the game's monitor and reads the screen.
# -List picture: a borderless window that shows this picture of the raid's extract list in its top right corner,
# as big as the game would draw it here, while the file -When exists.
# -Top picture: the same with a picture of the top quarter of the game (the end-of-raid screens), across the top.
# -At 'x,y,w,h': a borderless window at that place, not always on top. -Lost file: a line is added there each time
# the window stops being the active one. -NoPointer file: the mouse pointer is hidden over the window while it exists.
param([string]$List = '', [string]$When = '', [string]$Top = '', [string]$At = '', [string]$Lost = '', [string]$NoPointer = '', [string]$Title = 'EscapeFromTarkov')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object System.Windows.Forms.Form
$f.Text = $Title
$f.BackColor = [System.Drawing.Color]::FromArgb(20, 20, 20)
if ($Top) { $List = $Top }
if ($List) {
  $f.FormBorderStyle = 'None'
  $f.BackColor = [System.Drawing.Color]::FromArgb(70, 74, 66)
  $img = [System.Drawing.Image]::FromFile($List)
  $h = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Height; $w = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Width
  $p = New-Object System.Windows.Forms.PictureBox
  $p.SizeMode = 'StretchImage'; $p.Image = $img; $p.Visible = $false
  $p.Size = New-Object System.Drawing.Size([int]($img.Width * $h / 1440), [int]($img.Height * $h / 1440))
  $p.Location = New-Object System.Drawing.Point(($w - $p.Width), 0)
  if ($Top) { $p.Size = New-Object System.Drawing.Size([int]($h / 4 * $img.Width / $img.Height), [int]($h / 4)); $p.Location = New-Object System.Drawing.Point([int](($w - $p.Width) / 2), 0) }
  $f.Controls.Add($p)
  $t = New-Object System.Windows.Forms.Timer
  $t.Interval = 100
  $t.Add_Tick({ $p.Visible = Test-Path $When })
  $t.Start()
}
if ($At) {
  $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'
  $f.Bounds = New-Object System.Drawing.Rectangle([int[]]($At -split ','))
} else {
  $f.WindowState = 'Maximized'
  $f.TopMost = $true
}
if ($NoPointer) {
  $script:hid = $false
  $n = New-Object System.Windows.Forms.Timer
  $n.Interval = 50
  $n.Add_Tick({ $want = Test-Path $NoPointer; if ($want -ne $script:hid) { $script:hid = $want; if ($want) { [System.Windows.Forms.Cursor]::Hide() } else { [System.Windows.Forms.Cursor]::Show() } } })
  $n.Start()
}
if ($Lost) { $f.Add_Deactivate({ Add-Content $Lost (Get-Date -Format o) }) }
$l = New-Object System.Windows.Forms.Label
$l.ForeColor = [System.Drawing.Color]::FromArgb(220, 220, 210)
$l.Font = New-Object System.Drawing.Font('Arial', 28)
$l.AutoSize = $true
$l.Location = New-Object System.Drawing.Point(80, 80)
$l.Text = "Debut`r`n`r`nShootout Picnic`r`n`r`nDelivery From the Past`r`n`r`nThe Punisher - Part 1"
$f.Controls.Add($l)
[System.Windows.Forms.Application]::Run($f)
