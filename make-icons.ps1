Add-Type -AssemblyName System.Drawing

# Иконки в стиле Авито: белый скруглённый квадрат и четыре фирменных круга.
# Координаты кругов повторяют пропорции официального знака Авито.
$out = Join-Path $PSScriptRoot 'icons'
New-Item -ItemType Directory -Force -Path $out | Out-Null

$bg = [System.Drawing.Color]::FromArgb(255, 255, 255, 255)
$border = [System.Drawing.Color]::FromArgb(255, 223, 235, 245)
$green = [System.Drawing.Color]::FromArgb(255, 4, 224, 97)
$red = [System.Drawing.Color]::FromArgb(255, 255, 64, 83)
$purple = [System.Drawing.Color]::FromArgb(255, 150, 94, 235)
$blue = [System.Drawing.Color]::FromArgb(255, 0, 170, 255)

foreach ($s in 16, 32, 48, 128) {
  $w = [float]$s
  $h = [float]$s
  $f = $s / 128.0

  $bmp = New-Object System.Drawing.Bitmap($s, $s, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  # Скруглённый квадрат
  $r = [float]($s * 0.22)
  $d = $r * 2
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, $d, $d, 180, 90)
  $path.AddArc($w - $d, 0, $d, $d, 270, 90)
  $path.AddArc($w - $d, $h - $d, $d, $d, 0, 90)
  $path.AddArc(0, $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()

  $bgBrush = New-Object System.Drawing.SolidBrush($bg)
  $g.FillPath($bgBrush, $path)

  # Фирменные круги: зелёный, красный, фиолетовый, синий
  function Add-Dot($cx, $cy, $radius, $color) {
    $brush = New-Object System.Drawing.SolidBrush($color)
    $g.FillEllipse($brush, [float](($cx - $radius) * $f), [float](($cy - $radius) * $f), [float]($radius * 2 * $f), [float]($radius * 2 * $f))
    $brush.Dispose()
  }

  Add-Dot 44.9 76.3 28.8 $green
  Add-Dot 94.8 84.1 17.0 $red
  Add-Dot 50.4 33.0 10.8 $purple
  Add-Dot 88.1 39.5 23.4 $blue

  # Тонкая рамка, чтобы иконка читалась на светлой панели браузера
  $penW = [float][Math]::Max(1.0, $s * 0.012)
  $pen = New-Object System.Drawing.Pen($border, $penW)
  $g.DrawPath($pen, $path)

  $g.Dispose()
  $bmp.Save((Join-Path $out ("icon{0}.png" -f $s)), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}

Write-Output "icons done"
