# Abre um .docx no Microsoft Word real (COM, invisível) e relata o que o Word entende dele.
# Uso: powershell -File scripts\word-check.ps1 caminho.docx [saida.pdf]
param([Parameter(Mandatory)] [string]$Path, [string]$Pdf)
$ErrorActionPreference = 'Stop'
$Path = (Resolve-Path $Path).Path
# nunca mexe num Word que o usuário esteja usando
if (Get-Process WINWORD -ErrorAction SilentlyContinue) { throw 'Feche o Word antes de rodar esta verificação.' }
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  # OpenAndRepair = false; se o arquivo estiver corrompido o Word lança erro aqui
  $doc = $word.Documents.Open($Path, $false, $true, $false)
  $pages = $doc.ComputeStatistics(2)
  $words = $doc.ComputeStatistics(0)
  "PAGINAS=$pages PALAVRAS=$words PARAGRAFOS=$($doc.Paragraphs.Count) TABELAS=$($doc.Tables.Count) IMAGENS=$($doc.InlineShapes.Count) LINKS=$($doc.Hyperlinks.Count)"
  $s = $doc.PageSetup
  "PAGINA larg=$([math]::Round($s.PageWidth/28.35,2))cm alt=$([math]::Round($s.PageHeight/28.35,2))cm orient=$($s.Orientation) margemEsq=$([math]::Round($s.LeftMargin/28.35,2))cm"
  $hdr = $doc.Sections(1).Headers(1).Range.Text.Trim()
  $ftr = $doc.Sections(1).Footers(1).Range.Text.Trim()
  "CABECALHO='$hdr' RODAPE='$ftr' NUMPAG=$($doc.Sections(1).Footers(1).PageNumbers.Count)"
  $i = 0
  foreach ($p in $doc.Paragraphs) {
    $i++; if ($i -gt 40) { break }
    $r = $p.Range
    $t = $r.Text.Trim(); if ($t.Length -gt 30) { $t = $t.Substring(0, 30) }
    $f = $r.Font
    $list = $r.ListFormat.ListType
    "  [$i] estilo='$($p.Style.NameLocal)' alin=$($p.Alignment) recuo=$([math]::Round($p.LeftIndent/28.35,2)) lista=$list fonte='$($f.Name)' tam=$($f.Size) N=$($f.Bold) I=$($f.Italic) S=$($f.Underline) T=$($f.StrikeThrough) cor=$($f.Color) :: $t"
  }
  if ($Pdf) { $doc.ExportAsFixedFormat($Pdf, 17); "PDF=$Pdf" }
  $doc.Close(0)
  'WORD_OK'
} finally {
  try { $word.Quit() } catch { } # com licença expirada o Quit falha; encerra o processo que abrimos
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
  Get-Process WINWORD -ErrorAction SilentlyContinue | Stop-Process -Force
}
