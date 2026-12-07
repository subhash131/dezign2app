Add-Type -AssemblyName System.Drawing

$pngSource = Join-Path $PSScriptRoot "../../web/public/icon.png"
if (Test-Path $pngSource) {
    $srcPath = Resolve-Path $pngSource
} else {
    $srcPath = Resolve-Path "$PSScriptRoot/../../web/app/favicon.ico"
}
$srcBmp = [System.Drawing.Bitmap]::FromFile($srcPath)
Write-Host "Source Image: $($srcBmp.Width)x$($srcBmp.Height)"

function Save-CenteredPng {
    param(
        [System.Drawing.Image]$SourceImage,
        [string]$OutPath,
        [int]$Width,
        [int]$Height,
        [double]$FillRatio = 1.0
    )

    $bmp = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $maxW = $Width * $FillRatio
    $maxH = $Height * $FillRatio
    $scale = [Math]::Min($maxW / $SourceImage.Width, $maxH / $SourceImage.Height)
    $destW = [Math]::Max(1, [int]($SourceImage.Width * $scale))
    $destH = [Math]::Max(1, [int]($SourceImage.Height * $scale))
    $destX = [int](($Width - $destW) / 2)
    $destY = [int](($Height - $destH) / 2)

    $g.DrawImage($SourceImage, $destX, $destY, $destW, $destH)
    $g.Dispose()

    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

$buildDir = Resolve-Path "$PSScriptRoot/../"
$buildPath = Join-Path $buildDir "build"
if (!(Test-Path $buildPath)) {
    New-Item -ItemType Directory -Path $buildPath | Out-Null
}
$appxPath = Join-Path $buildPath "appx"
if (!(Test-Path $appxPath)) {
    New-Item -ItemType Directory -Path $appxPath | Out-Null
}
$publicPath = Join-Path $buildDir "public"

$destPngBuild = Join-Path $buildPath "icon.png"
$destPngPublic = Join-Path $publicPath "icon.png"

Save-CenteredPng -SourceImage $srcBmp -OutPath $destPngBuild -Width 512 -Height 512
Save-CenteredPng -SourceImage $srcBmp -OutPath $destPngPublic -Width 512 -Height 512

# Microsoft Store AppX visual assets (prevents fallback to SampleAppx placeholder icons)
$appxAssets = @(
    @{ Name = "StoreLogo.png"; Width = 50; Height = 50; Fill = 0.85 },
    @{ Name = "Square44x44Logo.png"; Width = 44; Height = 44; Fill = 0.85 },
    @{ Name = "Square150x150Logo.png"; Width = 150; Height = 150; Fill = 0.65 },
    @{ Name = "Wide310x150Logo.png"; Width = 310; Height = 150; Fill = 0.65 },
    @{ Name = "LargeTile.png"; Width = 310; Height = 310; Fill = 0.65 },
    @{ Name = "SmallTile.png"; Width = 71; Height = 71; Fill = 0.75 },
    @{ Name = "SplashScreen.png"; Width = 620; Height = 300; Fill = 0.55 }
)

foreach ($asset in $appxAssets) {
    $outFile = Join-Path $appxPath $asset.Name
    Save-CenteredPng -SourceImage $srcBmp -OutPath $outFile -Width $asset.Width -Height $asset.Height -FillRatio $asset.Fill
}

$srcBmp.Dispose()

Write-Host "Successfully generated square PNGs and AppX Store assets at $buildPath and $publicPath"
