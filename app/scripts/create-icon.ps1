$iconProject=Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Path (Join-Path $iconProject 'build'),(Join-Path $iconProject 'electron/assets') -Force | Out-Null
Add-Type -AssemblyName System.Drawing
$iconBitmap=[System.Drawing.Bitmap]::new(256,256)
$iconGraphics=[System.Drawing.Graphics]::FromImage($iconBitmap)
$iconGraphics.Clear([System.Drawing.Color]::Transparent)
$iconPalette=@{a='#314d3a';b='#87a778';c='#c5d9a5';d='#f6df9f';e='#bc9657'}
$iconPixels=@('................','..aaaaaaaaaaaa..','.abbbbbbbbbbbba.','.abccccccccccba.','.abccccccccccba.','.abccccccccccba.','.aaaaaaaaaaaaaa.','.abbbaddddabbba.','.abbbaddddabbba.','.abbbadeedabbba.','.abbbaddddabbba.','.abbbbbbbbbbbba.','.abbbbbbbbbbbba.','.aeeeeeeeeeeeea.','..aaaaaaaaaaaa..','................')
for($iconY=0;$iconY -lt $iconPixels.Count;$iconY++){
  for($iconX=0;$iconX -lt [Math]::Min(16,$iconPixels[$iconY].Length);$iconX++){
    $iconKey=[string]$iconPixels[$iconY][$iconX]
    if($iconPalette.ContainsKey($iconKey)){
      $iconBrush=[System.Drawing.SolidBrush]::new([System.Drawing.ColorTranslator]::FromHtml($iconPalette[$iconKey]))
      $iconGraphics.FillRectangle($iconBrush,$iconX*16,$iconY*16,16,16)
      $iconBrush.Dispose()
    }
  }
}
$iconBitmap.Save((Join-Path $iconProject 'electron/assets/icon.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$iconHandle=$iconBitmap.GetHicon()
$iconObject=[System.Drawing.Icon]::FromHandle($iconHandle)
$iconStream=[System.IO.File]::Create((Join-Path $iconProject 'build/icon.ico'))
$iconObject.Save($iconStream)
$iconStream.Dispose()
$iconGraphics.Dispose()
$iconBitmap.Dispose()
