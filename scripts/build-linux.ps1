# Gera os pacotes Linux (AppImage e deb) usando o WSL e copia para dist-linux\ .
# Uso (no Windows, na pasta do projeto):  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-linux.ps1
# Opcoes: -Distro Ubuntu   -SkipBuild (so sincroniza e empacota; nao roda "node scripts/build.js")
param(
  [string]$Distro = 'Ubuntu',
  [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'

$proj = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$outDir = Join-Path $proj 'dist-linux'
New-Item -ItemType Directory -Force $outDir | Out-Null

# o bash roda dentro do WSL; fica num arquivo temporario (fim de linha LF) para evitar problemas de aspas
$bash = @'
set -euo pipefail
SRC="$1"; DEST="$HOME/word-clone-build"; SKIP_BUILD="$2"
export PATH="$HOME/node/bin:$PATH"

# --- Node (instalacao no HOME do usuario, sem sudo) ---
if ! command -v node >/dev/null 2>&1; then
  echo "[build-linux] Node nao encontrado: instalando em ~/node"
  mkdir -p "$HOME/node-dl"; cd "$HOME/node-dl"
  LINE=$(curl -fsS https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep 'linux-x64.tar.xz')
  F=$(echo "$LINE" | awk '{print $2}'); H=$(echo "$LINE" | awk '{print $1}')
  curl -fsSL -o "$F" "https://nodejs.org/dist/latest-v24.x/$F"
  echo "$H  $F" | sha256sum -c -
  rm -rf "$HOME/node"; mkdir "$HOME/node"; tar -xJf "$F" -C "$HOME/node" --strip-components=1
fi
echo "[build-linux] node $(node -v), npm $(npm -v)"

# --- sincroniza o projeto (sem node_modules, dist*, .git) ---
mkdir -p "$DEST"
rsync -a --delete --exclude='/node_modules' --exclude='/dist' --exclude='/dist-*' --exclude='/.git' --exclude='/bin/ant.exe' --exclude='/vendor/*/win32-*' "$SRC/" "$DEST/"
cd "$DEST"
# --- binarios embutidos do Linux (Tectonic, gh): confere/baixa com versao fixa e SHA256 ---
node scripts/fetch-vendor.js --only linux
chmod +x vendor/*/linux-x64/tectonic vendor/*/linux-x64/bin/* 2>/dev/null || true

# --- dependencias (so reinstala quando o package-lock muda) ---
STAMP="node_modules/.lock-hash"
H=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ ! -f "$STAMP" ] || [ "$(cat "$STAMP")" != "$H" ]; then
  echo "[build-linux] npm ci"
  npm ci --no-audit --no-fund
  echo "$H" > "$STAMP"
fi

# --- build do app e pacotes ---
if [ "$SKIP_BUILD" != "1" ]; then node scripts/build.js; fi
node scripts/make-icon.js
node scripts/gen-linux-integration.js
rm -rf dist
npx electron-builder --linux AppImage deb --x64

# --- artefatos ---
OUT="$SRC/dist-linux"
mkdir -p "$OUT"
rm -f "$OUT"/*.AppImage "$OUT"/*.deb
cp dist/*.AppImage dist/*.deb "$OUT/"
ls -la "$OUT"
'@
$tmp = Join-Path ([IO.Path]::GetTempPath()) 'build-linux-wsl.sh'
[IO.File]::WriteAllText($tmp, ($bash -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))

$wslSrc = (& wsl -d $Distro -- wslpath -a ($proj -replace '\\', '/')).Trim()
$wslTmp = (& wsl -d $Distro -- wslpath -a ($tmp -replace '\\', '/')).Trim()
if (-not $wslSrc) { throw 'Nao foi possivel converter o caminho do projeto para o WSL.' }

& wsl -d $Distro -- bash $wslTmp $wslSrc $(if ($SkipBuild) { '1' } else { '0' })
if ($LASTEXITCODE -ne 0) { throw "A compilacao no WSL falhou (codigo $LASTEXITCODE)." }

$arts = Get-ChildItem $outDir -Include *.AppImage, *.deb -Recurse
if (-not $arts) { throw 'Nenhum pacote foi gerado em dist-linux.' }
$arts | ForEach-Object { '{0}  {1:N1} MB' -f $_.FullName, ($_.Length / 1MB) }
