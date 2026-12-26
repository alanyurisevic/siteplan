# Draws Siteplan's icon and puts a shortcut on the desktop. Safe to run again.
param([string]$To = [Environment]::GetFolderPath('Desktop'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$app = $PSScriptRoot; $ico = Join-Path $app 'siteplan.ico'; $size = 256
$b = New-Object Drawing.Bitmap $size, $size; $g = [Drawing.Graphics]::FromImage($b); $g.SmoothingMode = 'AntiAlias'
$g.TranslateTransform(128, 132); $g.ScaleTransform(11, 11)
$fill = New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml('#f3a9b8')); $line = New-Object Drawing.Pen ([Drawing.ColorTranslator]::FromHtml('#a8435a')), 0.7; $line.LineJoin = 'Round'
foreach ($i in 0..4) {
  $p = New-Object Drawing.Drawing2D.GraphicsPath
  $p.AddBezier(0, -1.2, -5.2, -4, -4.6, -10.6, -1, -10.8); $p.AddLine(-1, -10.8, 0, -9.6); $p.AddLine(0, -9.6, 1, -10.8); $p.AddBezier(1, -10.8, 4.6, -10.6, 5.2, -4, 0, -1.2); $p.CloseFigure()
  $g.FillPath($fill, $p); $g.DrawPath($line, $p); $g.RotateTransform(72)
}
$g.FillEllipse((New-Object Drawing.SolidBrush $line.Color), -1.5, -1.5, 3, 3); $g.Dispose()
$m = New-Object IO.MemoryStream; $b.Save($m, [Drawing.Imaging.ImageFormat]::Png); $png = $m.ToArray()
$w = New-Object IO.BinaryWriter ([IO.File]::Create($ico))
$w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]1); $w.Write([byte[]](0, 0, 0, 0)); $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$png.Length); $w.Write([uint32]22); $w.Write($png); $w.Close()
$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $To 'Siteplan.lnk'))
$s.TargetPath = (Get-Command bun.exe).Source; $s.Arguments = 'start.ts'; $s.WorkingDirectory = $app; $s.IconLocation = $ico; $s.WindowStyle = 7; $s.Description = 'Projects, tasks and Claude chats'; $s.Save()
Write-Output (Join-Path $To 'Siteplan.lnk')
