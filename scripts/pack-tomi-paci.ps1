$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$cacheDir = Join-Path $root 'tts\cache'
$releaseDir = Join-Path $root 'release'
$zipPath = Join-Path $releaseDir 'tomi-paci-audio.zip'

if (-not (Test-Path $cacheDir)) {
  Write-Error "Složka tts\cache neexistuje: $cacheDir"
  exit 1
}

$mp3Files = Get-ChildItem -Path $cacheDir -Filter '*.mp3' -File
if ($mp3Files.Count -eq 0) {
  Write-Error "Ve složce tts\cache nejsou žádné .mp3 soubory."
  exit 1
}

if (-not (Test-Path $releaseDir)) {
  New-Item -ItemType Directory -Path $releaseDir | Out-Null
}
if (Test-Path $zipPath) {
  Remove-Item -Path $zipPath -Force
}

Write-Host "Balím $($mp3Files.Count) MP3 nahrávek Tomiho Paciho do $zipPath ..."
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  $cacheDir,
  $zipPath,
  [System.IO.Compression.CompressionLevel]::Fastest,
  $false
)

$sizeMb = [math]::Round((Get-Item $zipPath).Length / 1MB, 1)
Write-Host ""
Write-Host "HOTOVO: $zipPath ($sizeMb MB, $($mp3Files.Count) souborů)" -ForegroundColor Green
Write-Host ""
Write-Host "Další krok pro sdílení přes GitHub:"
Write-Host "  1. Otevři své GitHub repo -> Releases -> Draft a new release."
Write-Host "  2. Nahraj soubor release\tomi-paci-audio.zip jako asset (limit je 2 GB zdarma)."
Write-Host "  3. Zkopíruj přímou URL adresu souboru a vlož ji do launcher.config.json -> tomiPaciZipUrl."
