# Editor (Documentos + LaTeX)

Editor para Windows (Electron) com a interface do Word 2024 em português. Ao abrir, a tela inicial
oferece dois modos, e cada um troca a interface inteira:

- **Documentos**: arquivos `.docx` nativos, com paginação igual à do Word.
- **LaTeX**: projetos no fluxo do Overleaf (código e PDF lado a lado, compilação automática,
  SyncTeX, logs com erros clicáveis, autocompletar, histórico com Git e sincronização com o GitHub),
  com o visual do Word.

## Instalar em outra máquina

Os instaladores prontos ficam em **Releases** deste repositório (privado: entre com a sua conta).

- **Windows:** baixe `Editor-de-Documentos-Setup-<versão>.exe` e execute.
- **Linux (Ubuntu/Debian):** baixe o `.deb` e instale com
  `sudo apt install ./Editor-de-Documentos-<versão>-amd64.deb`.
- **Linux (qualquer distribuição):** baixe o `.AppImage`, depois
  `chmod +x Editor-de-Documentos-<versão>-x86_64.AppImage` e execute.

Pelo terminal, com o GitHub CLI logado: `gh release download --repo eddieandrews/editor-de-documentos --pattern "*.deb"`.

Para compilar a partir do código: `npm install`, depois `npm run dist` (Windows) ou `npm run dist:linux`
(Linux). O binário `bin/ant.exe` (login com conta Anthropic) não fica no git; os instaladores já o incluem.

É uma implementação própria: nenhum código, ícone ou recurso da Microsoft ou do Overleaf foi copiado.
A fonte Aptos é carregada em tempo de execução do cache do Office instalado.

O modo LaTeX usa o MiKTeX ou o TeX Live instalado (pdfLaTeX, XeLaTeX, LuaLaTeX, BibTeX, Biber). Não
precisa de Perl nem do latexmk. O GitHub usa o `git` e o GitHub CLI (`gh auth login`); o app nunca
pede nem guarda senhas. Os projetos ficam em `Documentos\Projetos LaTeX`.

```bash
npm start          # compila e abre o editor
npm test           # .docx (ida e volta), compilação LaTeX/SyncTeX e fluxo Git (com remoto local)
npm run smoke      # abre o app real nos três modos (Documentos, LaTeX, tela inicial) e testa tudo
npm run compare    # compara a paginação com o Word real (precisa do Word instalado e fechado)
npm run compare -- C:\caminho\documento.docx
npm run dist       # gera o instalador em dist\Editor-de-Documentos-Setup-<versão>.exe
```

## Atualizações

O app avisa quando há uma versão nova (pílula "Nova versão X" no cabeçalho e cartão na tela inicial, com as Novidades) e atualiza com um clique. As versões ficam em releases do repositório privado `eddieandrews/editor-de-documentos`, lidas pelo **GitHub CLI** (`gh`) que já está logado na máquina: o app não guarda nem lê tokens. Instale o gh e rode `gh auth login` uma vez.

- Verifica ~15 s depois de abrir e a cada 6 h (desligue em Ajuda > Atualizações); "Verificar atualizações" também está em Ajuda e no Ctrl+K. "Depois" esconde o aviso; "Pular esta versão" o esconde até a próxima.
- "Atualizar agora" baixa o arquivo da sua plataforma (`gh release download`), pergunta se há trabalho não salvo e reinicia: Windows roda o instalador em silêncio (`--updated /S --force-run`); Linux AppImage substitui o próprio arquivo; Linux .deb usa `pkexec apt-get install`.
- Só funciona no app instalado (não em `npm start`). Código em `updater/` e `src/update/`; `UPDATE_MOCK=<arquivo.json>` simula uma versão nova para testes (sem rede nem instalação).

## Estrutura

| Pasta/arquivo | Conteúdo |
|---|---|
| `main.js`, `preload.js` | janela, arquivos, PDF/impressão, fontes do sistema, ortografia |
| `docx/` | exportador e importador `.docx` próprios (estilos do Normal.dotm do Word 2024) |
| `src/app.js` | editor (TipTap), página, cabeçalho/rodapé, salvar/abrir, rascunho |
| `src/pagination.js` | páginas na tela com as regras do Word (linhas órfãs/viúvas, títulos com o próximo, cabeçalho de tabela repetido) |
| `src/ribbon.js`, `src/dialogs.js`, `src/panels.js` | faixa de opções, diálogos, navegação, régua, status, Arquivo |
| `scripts/` | testes e comparação com o Word via COM |

## Atalhos (iguais ao Word em português)

Ctrl+N negrito · Ctrl+I itálico · Ctrl+S sublinhado · Ctrl+B salvar · Ctrl+O novo · Ctrl+A abrir ·
Ctrl+T selecionar tudo · Ctrl+L localizar · Ctrl+U substituir · Ctrl+E/J/G/Q alinhamento ·
Ctrl+K link · Ctrl+Enter quebra de página · Ctrl+R refazer · F12 salvar como.

## Modo LaTeX: atalhos (iguais ao Overleaf)

Ctrl+S ou Ctrl+Enter recompila · Ctrl+B/Ctrl+I negrito/itálico · Ctrl+/ comenta ·
Ctrl+F localiza no arquivo · Ctrl+Shift+F localiza no projeto · Ctrl+G vai para a linha ·
Ctrl+Shift+J mostra no PDF · clique duplo no PDF volta ao código.

## Limitações conhecidas

- Modo LaTeX: não há edição em tempo real com outras pessoas, comentários, controle de alterações nem
  editor visual (a colaboração é pelo GitHub). A contagem de palavras é aproximada (como o texcount).

- Cabeçalho e rodapé aceitam só texto simples (sem imagens ou formatação).
- Uma linha de tabela mais alta que a página não se divide.
- No PDF/impressão o cabeçalho da tabela não se repete em cada página (na tela, sim).
- Recursos do Word sem equivalente aqui: comentários, controle de alterações, sumário, notas de rodapé, colunas, caixas de texto e imagens flutuantes.

## Linux

O aplicativo também roda no Linux (x64), com os mesmos modos: Documentos, LaTeX, Planilhas, Apresentações, PDF.

**Instalação**

- **AppImage** (qualquer distribuição): `chmod +x Editor-de-Documentos-2.9.0-x86_64.AppImage` e execute com duplo clique ou `./Editor-de-Documentos-2.9.0-x86_64.AppImage`.
  Se o sistema bloquear o sandbox do Chromium (Ubuntu 24.04 ou mais novo), use `--no-sandbox` ou habilite `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0`.
- **deb** (Debian/Ubuntu): `sudo apt install ./Editor-de-Documentos-2.9.0-amd64.deb`. Aparece no menu em "Escritório" e em "Abrir com"
  para .docx, .xlsx, .csv, .pptx, .tex e .pdf.

**Gerar os pacotes** (no Windows, com o WSL): `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-linux.ps1`;
os arquivos saem em `dist-linux\`. No próprio Linux: `npm ci && npm run dist:linux`.

**Requisitos opcionais**

- **LaTeX**: instale o TeX Live, por exemplo `sudo apt install texlive-latex-extra texlive-xetex texlive-luatex texlive-lang-portuguese texlive-bibtex-extra biber`
  (o pacote deb já os recomenda). O editor chama `pdflatex`, `xelatex`, `lualatex`, `bibtex`, `biber` e `makeindex` do PATH. Sem eles, o modo LaTeX mostra a instrução de instalação.
- **Fontes**: o editor lista as fontes do `fc-list`. Para boa fidelidade com documentos do Word instale `fonts-crosextra-carlito` (Calibri),
  `fonts-crosextra-caladea` (Cambria) e `fonts-liberation` (Arial/Times). Aptos e Segoe UI não existem no Linux; usa-se Ubuntu, Cantarell, Noto Sans ou DejaVu Sans no lugar.
- **Git e GitHub**: `sudo apt install git gh` (o `gh` é o GitHub CLI).
- **Claude Code**: instale o programa oficial; o editor o procura em `~/.local/bin`, `~/.claude/local`, `/usr/local/bin` e no PATH do shell de login.

**Diferenças em relação ao Windows**

- O login com a conta da Anthropic pelo programa `ant` só aparece se o binário `bin/ant` estiver incluído no pacote; sem ele, use uma chave de API ou o Claude Code.
  A chave de API é guardada com o chaveiro do sistema (libsecret/GNOME Keyring ou KWallet); sem chaveiro, o aplicativo não consegue salvá-la.
- As fontes da nuvem do Office (Aptos etc.) não existem; o MiKTeX não instala pacotes sozinho: use o `tlmgr` ou os pacotes `texlive-*` da distribuição.
- A pasta do Google Drive/OneDrive é procurada em `~/Meu Drive`, `~/My Drive`, `~/Google Drive` e `~/OneDrive` (sem letras de unidade).
- A pré-visualização/impressão usa o CUPS do sistema.
