# Compara a paginação do Editor com a do Microsoft Word real, parágrafo a parágrafo.
# Uso:  npm run compare                 (gera um documento de amostra variado)
#       npm run compare -- C:\caminho\documento.docx
# Requer o Word instalado e FECHADO (o script abre uma instância invisível e a encerra).
param([string]$Docx)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
if (Get-Process WINWORD -ErrorAction SilentlyContinue) { throw 'Feche o Word antes de rodar a comparação.' }
if (-not $Docx) {
  $Docx = Join-Path $env:TEMP 'editor-amostra.docx'
  node scripts/make-sample.js $Docx | Out-Null
}
$Docx = (Resolve-Path $Docx).Path
$editorJson = Join-Path $env:TEMP 'editor-paginas.json'
$wordJson = Join-Path $env:TEMP 'word-paginas.json'

Write-Host "Documento: $Docx"
Write-Host 'Medindo no Editor...'
$env:COMPARE_DOCX = $Docx; $env:COMPARE_OUT = $editorJson
npm run build --silent | Out-Null
node scripts/smoke-run.js | Out-Null
Remove-Item Env:COMPARE_DOCX, Env:COMPARE_OUT

Write-Host 'Medindo no Word...'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\word-pages.ps1 $Docx $wordJson
node scripts/compare-pages.js $editorJson $wordJson
