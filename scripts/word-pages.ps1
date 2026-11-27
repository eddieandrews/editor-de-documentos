# Pergunta ao Word real em que página cada parágrafo de um .docx cai (para comparar a paginação).
# Uso: powershell -File scripts\word-pages.ps1 arquivo.docx saida.json
param([Parameter(Mandatory)] [string]$Path, [Parameter(Mandatory)] [string]$Out)
$ErrorActionPreference = 'Stop'
if (Get-Process WINWORD -ErrorAction SilentlyContinue) { throw 'O Word já está aberto; feche-o para rodar a comparação.' }
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open((Resolve-Path $Path).Path, $false, $true, $false)
  $doc.Repaginate()
  $list = foreach ($p in $doc.Paragraphs) {
    $t = $p.Range.Text.Trim([char]13, [char]7, ' ', [char]11)
    if (-not $t) { continue }
    if ($t.Length -gt 30) { $t = $t.Substring(0, 30) }
    [pscustomobject]@{ text = $t; page = $p.Range.Information(3); y = [math]::Round($p.Range.Information(6), 1); lines = $p.Range.ComputeStatistics(1); ind = $p.LeftIndent; right = $p.RightIndent; first = $p.FirstLineIndent }
  }
  $list | ConvertTo-Json -Compress | Out-File -Encoding utf8 $Out
  "PARAGRAFOS=$(@($list).Count) PAGINAS=$($doc.ComputeStatistics(2))"
  $doc.Close(0)
} finally {
  try { $word.Quit() } catch { }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
  Get-Process WINWORD -ErrorAction SilentlyContinue | Stop-Process -Force
}
