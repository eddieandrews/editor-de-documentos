# Modo PDF: API do `ctx` para ferramentas

Cada ferramenta é um módulo em `src/pdf/tools/<id>.js` registrado em `src/pdf/tools/index.js`:

```js
export default { id, label, icon /* chave de src/icons.js */, color /* fundo do ícone */, order, open(panelEl, ctx), close?(ctx) };
```

`open` preenche `panelEl` (coluna esquerda; o botão de voltar do cabeçalho chama `close`). Há blocos prontos em `tools/ui.js`
(`section`, `toolBtn`, `palette`, `slider`) e `placeholder.js` (ferramenta "em breve"). Para registrar em tempo de execução: `ctx.registerTool(mod)`.
`ctx.openTool(id)` / `ctx.closeTool()` / `ctx.currentTool()`.

O `ctx` também está em `window.__pdf.ctx` (depuração e testes).

## Modelo e eventos

- `ctx.doc`: o documento do contrato `pdfedit/MODELO.md` (`name, path, sources, passwords, pages, fields, meta, decor`). O objeto `doc` é estável
  (muda por dentro quando se abre outro arquivo); `doc.pages` é substituído ao desfazer/refazer, então leia sempre `ctx.doc.pages` na hora.
- `ctx.state`: `{ on, off?, page, dirty, loaded, selection, pageCount, doc }`. `ctx.on(evento, fn)` devolve a função que cancela.
  Eventos: `open {keepView}`, `close`, `change {kind}` (qualquer alteração: `obj|pages|history|fields|import|open`), `objs {page}` (objetos de uma página mudaram),
  `pages` (ordem/rotação/lista de páginas mudou), `page` (página atual), `select`, `zoom`, `layout`, `tool`, `pointer`, `history`, `commit {label}`,
  `dirty`, `saved`, `toolopen`, `panel`.
- `ctx.commit(label)`: confirma o estado atual no histórico (≥ 100 passos; guarda 200). Quem altera objetos direto deve chamar `commit` no fim.
  `ctx.undo()`, `ctx.redo()`, `ctx.history()`, `ctx.discardChanges()` (volta ao último commit).
- `ctx.setDirty(v)`, `ctx.isModified()`.

## Objetos e páginas

- `ctx.addObj(pageIndex, obj, { commit = true, label, select = true })` (gera `id`, autor e data) → obj.
- `ctx.updateObj(pageIndex, id, patch | fn, label?)` (com `label`, confirma no histórico). `ctx.removeObj(pageIndex, id, { commit })`.
  `ctx.getObj(page, id)`, `ctx.findObj(id)`, `ctx.objsAt(page, x, y)`, `ctx.reorderObj(page, id, 'front'|'back'|'forward'|'backward')`.
- Seleção (sempre numa página só): `ctx.select(page, ids)`, `ctx.selection()` → `{ page, ids, objs }`. Também `deleteSelection`, `copySelection`, `pasteObjs`,
  `duplicateSelection`, `nudge(dx, dy)`, `selectAllOnPage`.
- `ctx.setPages(pages, { commit, label })`: troca a lista de páginas (reordenar/apagar/inserir/duplicar). Ao duplicar uma página, clone também `objs` e `removeAnnots`.
  `ctx.newPage(src, index, { rotate, size })` cria uma página do modelo. `ctx.rotatePages([i...], delta)`.
- `ctx.addSource(bytes, { password }) → { src, count }`: registra um PDF extra (em `doc.sources`, carregado também no pdf.js). Use `ctx.newPage(src, k)` para usar as páginas.
- `ctx.reload(bytes, { path, name, keepView })`: troca a fonte `main` (documento limpo, histórico vazio). `ctx.open({name, path, data})`, `ctx.newDocument(pages?)`, `ctx.close()`.
- Tipos de objeto, coordenadas (pontos, topo-esquerda do CropBox sem rotação) e campos: ver `pdfedit/MODELO.md`. Utilitários em `src/pdf/model.js`
  (`newObj`, `bbox`, `translate`, `resize`, `getAuthor`).

## Páginas, texto e renderização

- `ctx.currentPage()`, `ctx.goTo(i, { y })`, `ctx.pageSize(i)` → `{ w, h, rw, rh, rotate }` (w/h sem rotação; rw/rh como aparecem), `ctx.pageBase(i)`.
- `ctx.pageText(i)` → itens horizontais `{ str, x, y, w, h, size, baseline, family, bold, italic }` em pontos da página (sem rotação).
- `ctx.renderPage(i, scale, { objs = true, rotate = 'page'|0|90.., background, forView })` → `canvas` (scale = pixels por ponto). Pinta as anotações importadas e os objetos.
- `ctx.pdfPage(i)` / `ctx.pdfDoc(src)`: objetos do pdf.js. `ctx.annotsOf(src, index)`.
- Conversão: `ctx.toPage(i, clientX, clientY)` → `{x, y}`; `ctx.toClient(i, x, y)`; `ctx.pageAt(clientX, clientY)`; `ctx.pageEl(i)`, `ctx.objEl(page, id)`.
- Zoom e layout: `ctx.setZoom(z)`, `ctx.zoomIn/Out()`, `ctx.fitTo('width'|'page'|'actual')`, `ctx.setLayout('single'|'cont'|'two')`, `ctx.rotateView(90)`.

## Ponteiro e área central

- `ctx.setPointerTool({ id, cursor, onDown, onMove, onUp, onCancel })` (ou `null`): captura o mouse/caneta nas páginas. Os callbacks recebem
  `{ page, x, y, e, down }` em pontos da página. A ferramenta anterior recebe `onCancel`. `ctx.pointerTool()`.
- Ferramentas prontas de anotação: `ctx.setAnnotTool('note'|'comment'|'ink'|'rect'|'ellipse'|'line'|'arrow'|'text'|'whiteout'|'redact'|'link'|'highlight'|'underline'|'strike'|'squiggly'|'hand'|null)`.
  Estilos por tipo: `ctx.annot.styleOf(kind)` / `ctx.annot.setStyle(kind, { color, width, opacity })`.
  `ctx.markSelection(tipo)` marca o texto selecionado; `ctx.getTextSelection()`; `ctx.addImageObj(page, dataUrl, { x, y, w })`; `ctx.editText(page, id)`; `ctx.editComment(page, id)`; `ctx.editLink(page, id)`.
- `ctx.setCenterView(el | null)`: substitui a área de páginas por `el` (grade de organizar páginas etc.); `null` restaura.
- Realces de busca: `ctx.setHighlights(Map<página, [{x,y,w,h,m}]>, { m })`, `ctx.find(texto)`, `ctx.openFind()`.
- Painéis: `ctx.showPanel('thumbs'|'outline'|'comments'|'attach'|null)`.
- Ganchos para outros agentes: `ctx.hooks.stampMenu(anchor)` e `ctx.hooks.signMenu(anchor)` (menus dos botões Carimbo e Assinar da barra rápida): substitua-os.

## Montar, salvar, imprimir

- `ctx.build(options) → Uint8Array` (`pdf:build`; sem alterações devolve os bytes originais). `ctx.buildDoc()` devolve o `doc` pronto para o motor
  (cópia das páginas, respostas de comentários viram texto do comentário, páginas com `redact` já rasterizadas).
- `ctx.save({ saveAs, options })`: `pdf:save`; depois recarrega o arquivo gravado como `main`. Erros `SENHA:` devem ser tratados por quem chama (ver `withPassword` em `main.js`).
- `ctx.rasterizeForRedaction(pages?, dpi = 200)` → cópia das páginas com `raster` (PNG da página **sem rotação**, CropBox inteiro) e sem objetos sob as tarjas.
  O documento da tela não muda.
- `ctx.print()` (diálogo) / `ctx.printPages([i...])`; `ctx.present()` (apresentação em tela cheia do PDF montado).

## Utilidades de interface

- `ctx.toast(msg)`; `ctx.dialog.{ dialog, alert, confirm(title, text), prompt(title, label, value, { password }) }`; `ctx.call(canal, arg)` (`window.api.call` que lança erro quando `!ok`).
- `ctx.prefs` (+ `ctx.savePrefs()`): preferências persistentes em localStorage (`pdf-prefs`); o autor dos comentários fica em `localStorage['pdf-author']`.
- `ctx.askPassword(errada, src)` → senha ou `null`.
