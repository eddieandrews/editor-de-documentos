# Editor de Documentos — histórico e plano

Aplicativo Electron (Windows e Linux) em `C:\Users\eddie\Clones\word-clone`, com seis modos: **Documentos** (Word), **LaTeX** (Overleaf), **Planilhas** (Excel), **Apresentações** (PowerPoint), **Editor de PDF** (Acrobat) e **Apresentar PDF**, além do Claude integrado e da sincronização com o Google Drive.

- **Versão instalada em uso:** 2.9.0. Ela roda de `dist\win-unpacked\Editor de Documentos.exe`, que é o atalho fixado na barra de tarefas.
- **Instalador:** `dist\Editor-de-Documentos-Setup-2.9.0.exe`. Linux: `dist-linux\Editor-de-Documentos-2.9.0-x86_64.AppImage` e `...-amd64.deb`.

---

## 1. O que já foi feito

### Base (v1 → v2.1)
- **Clone do Word 2024 (modo Documentos):** feito com TipTap/ProseMirror, com a paginação idêntica à do Word real (comparada via COM).
  - Exportação e importação de .docx com código próprio (`docx/`).
  - Estilos do Word 2024, régua, cabeçalho e rodapé, tabelas, imagens, ortografia e impressão/PDF.
- **Modo LaTeX no estilo do Overleaf:**
  - Editor CodeMirror 6, PDF com pdf.js e compilação com MiKTeX (pdf/xe/lualatex, bibtex/biber).
  - SyncTeX, logs com erros por linha, estrutura do arquivo, histórico e busca.
- **GitHub:** várias contas (`gh`), login dentro do app (device flow), importar, clonar, enviar e baixar, e criar repositório.
- **Tela inicial:** escolha do modo.
- **Instalador NSIS:** associado a .docx e .tex.

### Claude integrado (v2.2 → v2.7.1)
- **Painel do Claude nos modos:** Documentos, LaTeX, Planilhas e Apresentações.
- **Recursos do painel:** streaming, cartões de edição, **Desfazer tudo**, aprovação opcional, ações rápidas e imagens coladas.
- **Dois motores:**
  - **API da Anthropic:** SDK `@anthropic-ai/sdk`. Funciona com chave criptografada (safeStorage) ou com login de conta (`bin/ant.exe` oficial, v2.10.0). A conta da API **está sem créditos**.
  - **Claude Code (assinatura Pro do usuário):** roda o `claude.exe` instalado em modo `-p` com stream-json (`claude/code.js`). Testado de verdade: funciona.
- **Ferramentas por modo:**
  - **Documentos:** ler blocos, substituir/inserir/apagar blocos, substituir seleção, localizar/substituir.
  - **LaTeX:** listar/ler/editar/gravar arquivos, compilar, log, abrir arquivo.
  - **Planilhas:** ler planilha, achar erros, escrever células (fórmulas em PT), formatar, classificar, inserir linhas, gráfico.
- **Guia "Claude" (v2.7.1):** motor, modelo, esforço e opções direto na faixa, além da situação da conexão.

### Modo Apresentar PDF (v2.4 → v2.4.4)
- **Janela de apresentação:**
  - Tela cheia, na mesma tela por padrão; **T** troca de monitor.
  - Página em pé em **metades**, com marcas de régua no meio da página A4 nos editores.
  - Funciona com passador de slides.
  - Abre na hora com "Preparando…" e guarda em cache o PDF de um documento sem alterações.
- **Como abrir:**
  - Botão **Apresentar** na barra de título, F5 e menu de recentes.
  - Arrastar um PDF para a janela, ou "Abrir com" no Windows.

### Modo Planilhas (v2.5 → v2.7)
- **Base:**
  - Grade em canvas.
  - Motor **HyperFormula** (GPL) com funções em português, `;` e vírgula decimal.
  - Formatação, formatos de número (numfmt), mesclar, congelar, filtro, classificar, formatação condicional e validação (listas com seta).
  - Gráficos (Chart.js), várias abas, nomes, localizar e imprimir.
  - **.xlsx** (ExcelJS) e **.csv**.
- **Correções para arquivos do Google Planilhas:**
  - Estilos de tabela (dxf), fonte e tamanhos padrão, texto com várias cores e tema do arquivo.
  - Fórmulas de matriz (fim do **#DESPEJAR!**) e `N()` vetorizado. 2.987 células conferidas.
- **Desempenho** (planilha de teste com 20 mil linhas):
  - Rolagem: 15 ms por quadro (antes desenhava até 2.000 linhas fora da tela).
  - Desfazer: 45 ms.
  - Classificar: 1 s, com as fórmulas ajustadas.

### Nuvem — Google Drive (v2.6)
- **Funciona com o Google Drive para computador** (`G:\Meu Drive`) ou com o OneDrive. Botão **Drive** nos modos Documentos, Planilhas e LaTeX.
- **Recursos:**
  - Salvar no Drive.
  - **PDF automático** ao lado do arquivo.
  - Recarregar quando o arquivo muda na nuvem, com aviso de conflito.
  - LaTeX: copiar o projeto para o Drive e criar projetos novos já no Drive.

---

## 2. Modo Apresentações (v2.8.0, tema laranja) — pronto e instalado

### O que foi feito
| Arquivo | O que é |
|---|---|
| `slides/pptx-read.js`, `slides/pptx-write.js` | Lê e grava .pptx (ver versões anteriores). Agora aplica o "Ajustar texto" do PowerPoint (`normAutofit fontScale`) e, no mestre, casa o espaço reservado só pelo tipo (corrigiu textos que vinham pretos). |
| `slides/ipc.js` | `slides:open`, `slides:open-path`, `slides:pick-image`, `slides:save`. As bibliotecas de .pptx só carregam no primeiro uso. |
| `src/slides/model.js` | `themeOf(deck)` junta o tema com o `themeOverride` do .pptx importado; `applyTheme` limpa o override. |
| `src/slides/render.js` | Usa `themeOf`; fontes que não existem no Windows (fontes da nuvem do Office/Google) caem numa parecida (`fallbackFor`). Texto que passa da caixa aparece, como no PowerPoint. |
| `src/slides/text.js` | html do editor ↔ parágrafos/execuções (`htmlToParas`, `parasToHtml`, `mapRuns`, `mapParas`, `textToHtml`). |
| `src/slides/stage.js` | Palco: zoom ajustado, seleção, mover/redimensionar/girar com guias inteligentes (Alt desliga, Shift trava), seleção por retângulo, edição de texto e de tabela. |
| `src/slides/fx.js` | Animações e transições com a Web Animations API (editor e apresentação). |
| `src/slides/main.js` | Editor completo: miniaturas (arrastar, Ctrl/Shift, menu), Classificação de Slides, toda a faixa, galerias, painel de animação, localizar/substituir, área de transferência (objetos, slides, imagens coladas/arrastadas), backstage, rascunho, salvamento automático, PDF/impressão (um slide por página), Drive e Claude. `window.__slides` para testes. |
| `show.html`, `src/slides/show.js` | Apresentação de slides: transições, animações por clique, passador, tela preta/branca, ir para o slide (número + Enter), repetir até Esc, Modo de Leitura (janela) e modo do apresentador (com dois monitores: atual, próximo, anotações, cronômetro). |
| `present/ipc.js` | `source: 'deck'` abre `show.html`; com o apresentador abre as duas janelas e sincroniza (`present-sync`). |
| `src/claude/slides.js` + `claude/tools.js`, `claude/code.js` | Claude no modo Apresentações: ler, criar/editar slides e elementos, tema, transições/animações, anotações. Motor Claude Code via `apresentacao.json`. |
| Integração | `main.js` (`PAGES.slides`, .pptx na linha de comando), `preload.js` (`slides:`, `presentSync`), `scripts/build.js`, `package.json` (arquivos, associação .pptx, versão 2.8.0), tela inicial (cartão laranja), botão "Trocar para Apresentações" nos outros modos. |
| `smoke-slides.js` | `node scripts/smoke-run.js slides`: cria slides, digita, arrasta, desfaz/refaz, efeitos, tema, salva e reabre .pptx, PDF, apresentação, abre `formation_planetary.pptx`, sem erros no console. |

### Testes desta etapa
- `slides`, `present`, `start`, `sheet`, `word`, `claude-sheet`, `npm test`: passam.
- `latex`: falhou 4 vezes seguidas e depois passou 6 vezes seguidas (inclusive com as bibliotecas de .pptx carregadas). Parece instável no ambiente (o PDF não aparece na tela, embora a compilação termine); causa não encontrada.
- PowerPoint (COM) abriu o .pptx salvo pelo teste: 2 slides, transição e animação reconhecidas.

### Falta
1. **Instalador trocado:** `dist` agora tem a 2.8.0 (a 2.7.1 foi apagada).
2. **Não testado de verdade:** Claude no modo Apresentações (API sem créditos; motor Claude Code não testado), Drive no modo Apresentações e o modo do apresentador com dois monitores.
3. **Ideias:** teste `claude-slides` com a API simulada; vídeos/áudio nos slides; SmartArt e gráficos nativos do PowerPoint.

---

## 2b. Editor de PDF (v2.9.0, tema cereja) e Linux — pronto e instalado

### O que foi feito
- **Contrato:** `pdfedit/MODELO.md` (modelo do documento, objetos, opções, canais `pdf:*`) e `src/pdf/API.md` (o `ctx` das ferramentas). Regras das ferramentas: `pdfedit/FASE2.md`.
- **Motor (`pdfedit/`):** pdf-lib + fontkit. Monta o PDF a partir do modelo mantendo formulários, marcadores e metadados; anotações reais com /AP; texto com fontes do sistema; marca d'água, cabeçalho/rodapé e numeração (`decor`, `pageStart`); criptografia e descriptografia próprias (AES-256/AES-128/RC4) em `crypto.js`; assinatura digital PKCS#7 com .pfx e validação (`sign.js`); exportar .docx; compactação de imagens (`compress.js`).
- **Interface (`pdf.html`, `pdf.css`, `src/pdf/`):** layout estilo Acrobat — "Todas as ferramentas" à esquerda, barra rápida, páginas com rolagem contínua (pdf.js com camadas de texto e formulário), painel direito (Miniaturas, Marcadores, Comentários, Anexos), busca, impressão, apresentar, desfazer/refazer.
- **Ferramentas (`src/pdf/tools/`):** Editar PDF (texto novo, editar texto existente, imagem, tarja, link), Comentar (nota, caixa, realce/sublinhado/tachado/ondulado, caneta, formas), Preencher e assinar (campos, marcas, data, assinatura desenhada/digitada/imagem, rubrica, certificado digital, validação com faixa verde/amarela/vermelha), Carimbos, Organizar páginas (grade com arrastar, girar, excluir, inserir, substituir, dividir, extrair), Combinar arquivos / Criar PDF, Exportar (imagens, Word, texto), Proteger (senha, permissões, propriedades), Redigir (texto, área, busca por CPF/CNPJ/e-mail..., páginas — rasteriza a página), Marca d'água / Cabeçalho e rodapé / Numeração, Compactar.
- **Ajustes finais:** cor de fundo das páginas (`decor.background`, aba "Fundo"), posição da marca d'água (`decor.watermark.position`: centro, topo, base, cantos, laterais), campos de formulário voltam ao valor original do arquivo ao desfazer, avisos repetidos não se empilham, `desktopName` para o Linux. Teste: `smoke-run.js pdf-fundo`.
- **Claude no PDF (`src/claude/pdf.js`):** lê, resume, busca, realça, comenta, preenche campos e carimba; motor Claude Code via `documento.json` / `edicoes.json`.
- **pdf.js:** os dados (`pdfjs/`: cmaps, fontes padrão, wasm de JPEG 2000/JBIG2, ICC) são copiados pelo build e usados também no LaTeX e no Apresentar.
- **Linux:** fontes via `fc-list`, Claude Code e gh procurados nos caminhos do Linux, pastas do Drive, mensagens do LaTeX (TeX Live), fontes de reserva no CSS; pacotes AppImage e deb com `scripts\build-linux.ps1` (WSL Ubuntu, Node em `~/node`, cópia em `~/word-clone-build`). Detalhes no README.

### Testes desta etapa
- `npm test` (inclui `pdf-test.js` — 202 verificações — e `pdf-compress-test.js`) passa no Windows; `pdf-test.js` passa também no Linux.
- Fumaça: `pdf`, `pdf-organize`, `pdf-fillsign`, `pdf-protect`, `pdf-fundo`, `claude-pdf` e todos os modos antigos passam no Windows (o `pdf` falhou uma vez por tempo com a máquina ocupada e passou nas duas execuções seguintes); os cinco do PDF passam também no Linux (WSL, `ELECTRON_DISABLE_SANDBOX=1`).

### Falta
1. **Instalador trocado:** `dist` agora tem a 2.9.0 (a 2.8.0 foi apagada).
2. **Linux:** o login com conta Anthropic precisa do binário `ant` para Linux (download não feito); `extraMetadata.homepage` no package.json é provisório; AppImage/deb não testados instalados de verdade; LaTeX precisa de TeX Live.
3. **Lacunas conhecidas do PDF:** editar texto existente só horizontal e com fonte aproximada; redação tira o texto selecionável da página inteira; assinar de novo invalida assinaturas anteriores; compactação pula imagens CMYK/com máscara.

---

## 2c. Animações por item/tópico e paleta Cereja (v2.10.0)

### O que foi feito
- **Animações nas Apresentações (`src/slides/animui.js`, `fx.js`, `model.js`):** cada elemento tem `e.anims = [{ id, type, trigger, dur, delay, order, para, seq, grp }]` (o antigo `e.anim` é migrado). Vários efeitos por objeto; multisseleção recebe o efeito na ordem da seleção; **Sequência** "Como um objeto / Tudo de uma vez / Por parágrafo / Por nível de tópico"; com o cursor dentro do texto o efeito vai só para os tópicos tocados. **Painel de Animação** (lista numerada, arrastar ou ▲▼ para reordenar, efeito/início/duração/atraso do item, reproduzir a partir de / tudo) e números no palco. Na apresentação cada tópico é um passo de clique.
- **.pptx:** grava `bldP build="p"` + `pRg` por parágrafo e lê de volta. Corrigido também na leitura: o cabeçalho da tabela vinha branco (pegava a cor da borda) e cores de sistema do tema (`windowText`) viravam `#NaNNaNNaN`.
- **Paleta de cores (`src/theme.js`, `src/paletteDialog.js`):** "Cereja" (padrão) leva a cor de cada modo para a família de tons do cereja mantendo o matiz (OKLCH: mesmo matiz, luminosidade e croma do cereja); "Tradicional" mantém as cores originais. Escolha no início e no Arquivo de cada modo (`localStorage 'app-palette'`).

### Testes desta etapa
- `npm test` e os 14 testes de fumaça passam no Windows; `smoke-slides.js` cobre multisseleção, por parágrafo, por nível, cursor num tópico, vários efeitos, painel, apresentação passo a passo e o .pptx.

### Falta
1. (feito na 2.10.0) Pacotes Linux publicados na Release do GitHub.

## 2d. Quadro branco, LaTeX apresenta na hora e visual cereja (v2.11.0)

### O que foi feito
- **Quadro branco (`board.html`, `board.css`, `board/ipc.js`, `src/board/`):** área infinita com pan/zoom, vários quadros com miniaturas, caneta com pressão, marcador, marca-texto, borracha (traço/área), laser, notas adesivas, texto, formas, conectores, imagens; colar imagem/texto, arrastar e soltar, PDF como fundo; seleção por laço, girar, agrupar, travar, desfazer; fundos (branco, pontilhado, quadriculado, pautado, quadro-negro); arquivo `.quadro` (zip), exportar PNG/PDF; apresentar em tela cheia desenhando por cima. Cor âmbar nas duas paletas. Teste: `smoke-run.js board`.
- **Tela inicial:** card "Apresentar" removido (apresentar existe em todos os modos); card e recentes do Quadro branco.
- **LaTeX apresenta na hora:** passa o caminho do PDF já compilado (`S.shownPdf`, `source:'path'`, `temp:true`) sem recompilar nem copiar bytes pelo IPC; a janela de apresentação mostra a página atual primeiro e mede as outras sob demanda. ~0,6 s num documento de 160 páginas (antes falhava com "object could not be cloned" depois do visualizador abrir o PDF).
- **Visual:** `src/design.js` (tokens comuns quentes no estilo do PDF: superfícies, linhas, raios, sombras, foco) aplicado a todos os modos só na paleta Cereja; a Tradicional fica como era.

### Falta
1. Quadro: sem recuperação de rascunho; girar/redimensionar vários itens juntos é aproximado.

---

## 2e. Fórmulas LaTeX em tudo, projetos por ferramenta e identidade própria (v2.12.0)

- **Planilhas:** leitor reserva para .xlsx que o ExcelJS recusa (Google Planilhas, LibreOffice, sistemas) e mensagens claras para senha, .xls renomeado, HTML e arquivo incompleto (`sheet/ipc.js`).
- **Fórmulas:** componente único `src/formula/editor.js` (KaTeX offline, prévia ao vivo, paleta de símbolos; API no topo do arquivo). Em Documentos (nó TipTap; .docx com OMML + LaTeX num content control; `docx/formula.js`), Apresentações (imagem com `latex:` no descr do .pptx), Quadro, Planilhas (só na planilha oculta de metadados) e PDF (não reedita após salvar).
- **Documentos:** Sumário com links, Comentários (comments.xml), Idioma da revisão, Ler em voz alta, Novidades, Enviar feedback, Sobre com versão (`src/docExtras.js`, `src/extras.js`). Sem colunas; sumário não se divide entre páginas.
- **LaTeX:** hyperref injetado na linha de comando (opção "Links no PDF"), visualizador segue links; excluir projeto (`latex:delete-project`); abas de pré-visualização; modo Código | Visual (`src/latex/visual.js`) com prévia flutuante de fórmulas.
- **Início:** só ferramentas; clicar abre a tela de projetos da ferramenta (Novo, Abrir, busca, Mostrar na pasta, Remover da lista, Excluir → Lixeira). `start/ipc.js`, `src/startTools.js`.
- **Identidade:** logos próprias (`src/logos.js`), ícone novo (`scripts/make-icon.js`), cores por ferramenta: Documentos #0E6B73, Planilhas #4B7A2B, Apresentações #A5620B, LaTeX #4A57A6, PDF #A4133C, Quadro #7B3F8E. Pendente: tiles multicoloridos do PDF e blocos "TeX" no Arquivo do LaTeX.

## 2f. Visual próprio, sem cara de Office (v2.13.0)

- Casca comum `src/shell/` (`shell.js` com instruções no topo, `shell.css.js`, `palette.js`; `lite.js` para PDF e Quadro): barra lateral à esquerda com as seções, cabeçalho fino com nome, busca de comandos (Ctrl+K; no LaTeX também Ctrl+Shift+P) e ações principais, ferramentas numa linha só em cartão flutuante com "Mais", Arquivo como painel lateral, barra de status discreta.
- Seções: Documentos (Texto, Inserir, Página, Referências, Revisar, Ver), Planilhas (Início, Inserir, Funções, Dados, Página, Ver), Apresentações (Criar, Inserir, Tema, Transições, Animações, Apresentar, Ver), LaTeX (Escrever, Inserir, Projeto, Revisar, Histórico e GitHub, Ver; árvore de arquivos recolhível), PDF (ferramentas na barra lateral), Quadro (Editar, Inserir, Organizar, Exibir, Quadros).
- Atalho: inserir link passou para Ctrl+Shift+K (Ctrl+K é a busca de comandos).
- Pendências: sem modo escuro na casca; nome da planilha não editável no cabeçalho; `design.js` ainda tem estilos antigos de `.tab`/`.qat`; smoke do PDF às vezes instável (tinta, prévia de fórmula).

## 3. Como trabalhar neste projeto (notas técnicas)

- **Gerar e testar:**
  - `node scripts/build.js` gera os pacotes.
  - `npm test` roda docx, latex, git e os testes do motor de PDF.
  - Testes de fumaça: `node scripts/smoke-run.js <modo>`. Modos: `word`, `latex`, `start`, `sheet`, `slides`, `present`, `claude-word`, `claude-latex`, `claude-sheet`, `pdf`, `pdf-organize`, `pdf-fillsign`, `pdf-protect`, `pdf-fundo`, `claude-pdf`, `cloud-word`, `cloud-sheet`, `cloud-latex`.
  - Os testes `cloud-*` precisam de `SMOKE_CLOUD_DIR`.
  - `SHOTS=<pasta>` salva capturas de tela.
- **Instalador:**
  - Gerar: `npx electron-builder --win nsis --x64 -c.directories.output=dist-new`.
  - Trocar: fechar o app (pedir ao usuário), apagar `dist`, renomear `dist-new` para `dist` e abrir `dist\win-unpacked\Editor de Documentos.exe`.
- **Cuidado — barras invertidas:** heredocs no Bash corrompem `\n`, `\t` e `\\`. Escrever scripts de alteração com a ferramenta Write (arquivos `scripts/_patch-*.js`, apagados depois).
- **Cuidado — Excel:** o Excel não abre arquivos por automação nesta máquina (licença). O **PowerPoint abre**, o que serve para validar .pptx.
- **Privacidade:** não enviar o e-mail do usuário para serviços externos.
- **Arquivos do usuário usados nos testes (só leitura):** em `Downloads`.
  - Planilhas: "Propriedades dos objetos observados (1)" e "(conferida)".
  - Apresentações: "formation_planetary.pptx" e "Aula06_Espirito_Santo_e_a_Vida_Crista.pptx".
- **Pendências conhecidas:**
  - A conta da API está sem créditos; o Claude funciona pelo motor Claude Code (assinatura Pro).
  - Planilhas: tabela dinâmica, imagens e gráficos nativos do Excel, e comentários.
  - PDF: edição de campos de PDF (pedido para depois).
