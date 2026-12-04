# Publica os instaladores no repositório público de versões (não roda sozinho: chame à mão).
# Uso: .\scripts\release-public.ps1 -Version 2.16.0 [-Notes release-notes.md]
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [string]$Notes = 'release-notes.md'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$Version = $Version.TrimStart('v')
$files = @(
  "dist\Editor-de-Documentos-Setup-$Version.exe",
  "dist-linux\Editor-de-Documentos-$Version-x86_64.AppImage",
  "dist-linux\Editor-de-Documentos-$Version-amd64.deb"
)
foreach ($f in $files) { if (-not (Test-Path $f)) { throw "Arquivo ausente: $f" } }
if (-not (Test-Path $Notes)) { throw "Arquivo de notas ausente: $Notes" }
$lines = foreach ($f in $files) { '{0}  {1}' -f (Get-FileHash $f -Algorithm SHA256).Hash.ToLower(), (Split-Path $f -Leaf) }
$sums = Join-Path $root 'SHA256SUMS.txt'
[System.IO.File]::WriteAllText($sums, (($lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
Get-Content $sums
gh release create "v$Version" --repo eddieandrews/editor-de-documentos-releases --title "Editor de Documentos $Version" --notes-file $Notes @files $sums
