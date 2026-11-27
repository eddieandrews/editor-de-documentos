# Modo PDF: modelo do documento e canais IPC

Este é o contrato entre a interface (`src/pdf/**`, `pdf.html`) e o processo principal (`pdfedit/**`).
O processo principal monta o PDF final a partir deste modelo com **pdf-lib** (`pdfedit/engine.js`).

## Documento (`doc`)

```js
doc = {
  name: 'Contrato',              // sem extensão
  path: 'C:\\...\\Contrato.pdf', // arquivo aberto (null = novo)
  sources: { main: Uint8Array, s2: Uint8Array, ... }, // PDFs originais (o aberto e os inseridos/combinados)
  passwords: { main: 'senha' },  // senha de abertura de cada fonte criptografada (opcional)
  pages: [page, ...],            // ordem final das páginas
  fields: { 'nome.campo': 'valor' | true | false | ['opção'] }, // valores dos campos de formulário (AcroForm) da fonte 'main'
  meta: { title, author, subject, keywords },   // opcional
  decor: {                        // opcional, aplicado a todas as páginas (ou a page.range) ao salvar
    watermark: { text, size: 60, color: '#A4133C', opacity: 0.15, angle: 45, image: null /* dataURL */ },
    header: { left: '', center: '', right: '' },
    footer: { left: '', center: 'Página <<page>> de <<total>>', right: '' },
    hfSize: 10, hfColor: '#000000', hfMargin: 28,  // tokens: <<page>> <<total>> <<date>> <<name>>
  },
}
```

## Página (`page`)

```js
page = {
  src: 'main',      // fonte; null = página em branco
  index: 0,         // índice (0-based) da página na fonte
  size: { w, h },   // só para página em branco (pontos)
  rotate: 0,        // valor FINAL de /Rotate (0, 90, 180, 270), já começa com a rotação original da página
  objs: [obj, ...], // objetos adicionados/editados nesta página
  removeAnnots: ['12R', ...], // anotações originais (ref de objeto do pdf.js: "12R" ou "12R0") que o editor importou para objs
                              // ou que o usuário apagou: o motor as remove de /Annots
  raster: null,     // dataURL PNG: substitui TODO o conteúdo da página por esta imagem (usado pela redação segura)
}
```

### Coordenadas dos objetos

Pontos (1/72"), relativos ao **canto superior esquerdo do CropBox** da página **sem rotação**, com y crescendo
para baixo. O motor converte para o espaço do PDF (origem embaixo à esquerda, somando o deslocamento do CropBox).
A interface mostra a página girada; ela converte entre tela e este espaço.

## Objetos (`obj`)

Todos têm `id` (string única) e `type`. Cores em `'#rrggbb'`, `opacity` 0..1 (padrão 1).

| type | campos | ao salvar |
|---|---|---|
| `text` | `x,y,w,h, text` (com `\n`), `font` ('Helvetica' \| 'Times' \| 'Courier' \| nome de fonte do sistema, ex. 'Arial'), `size`, `color`, `bold`, `italic`, `underline`, `align` ('left'\|'center'\|'right'), `lineHeight` (padrão 1.2), `bg` (cor de fundo ou null), `cover` ({x,y,w,h,color} opcional: retângulo que tapa o texto original, usado em "Editar texto") | conteúdo da página |
| `image` | `x,y,w,h, data` (dataURL png/jpeg/webp/gif/svg: o que não for png/jpeg a interface converte para png antes), `opacity`, `rotation` (graus) | conteúdo |
| `signature` | igual a `image` + `kind` ('signature'\|'initials') | conteúdo |
| `whiteout` | `x,y,w,h, color` (padrão branco) | conteúdo |
| `redact` | `x,y,w,h, color` (padrão preto) | a interface rasteriza a página em `page.raster` (com as tarjas) antes de salvar |
| `stamp` | `x,y,w,h, label` ('APROVADO', 'CONFIDENCIAL'...), `color`, `sub` (linha menor, ex. nome e data) | conteúdo |
| `check` | `x,y,w,h, glyph` ('check'\|'x'\|'dot'\|'line'), `color` | conteúdo |
| `rect` \| `ellipse` | `x,y,w,h, stroke, fill (ou null), width, opacity` | anotação Square/Circle (ou conteúdo, se achatar) |
| `line` \| `arrow` | `x1,y1,x2,y2, stroke, width, opacity` | anotação Line (com /LE OpenArrow no arrow) |
| `ink` | `strokes: [[[x,y],...], ...], stroke, width, opacity` | anotação Ink |
| `highlight` \| `underline` \| `strike` \| `squiggly` | `rects: [{x,y,w,h}], color, opacity, text` (texto marcado) | anotação de marcação de texto (QuadPoints) |
| `note` | `x,y, text, color, author, date (ISO)` | anotação Text (nota adesiva), ícone Comment |
| `comment` | `x,y,w,h, text, size, color, bg, border` | anotação FreeText |
| `link` | `x,y,w,h, url` ou `page` (índice 0-based no doc final) | anotação Link |

Anotações (`rect`, `ellipse`, `line`, `arrow`, `ink`, marcações, `note`, `comment`, `link`) recebem um
**appearance stream** (/AP) para aparecerem igual em qualquer leitor, e `/T` (autor), `/Contents` (texto do
comentário, campo `obj.comment` opcional em qualquer tipo), `/M` (data). Com `options.flatten`, todas viram
conteúdo da página.

## Opções de salvamento (`options`)

```js
options = {
  flatten: false,        // achata anotações em conteúdo
  flattenForms: false,   // achata os campos de formulário preenchidos
  compress: true,        // object streams
  encrypt: null | { userPassword: '', ownerPassword: '', permissions: { print: true, copy: true, modify: true, annotate: true, fillForms: true } },
}
```

## Canais IPC (`window.api.call('pdf:...')`, resposta `{ ok, value | error }`)

| canal | argumento | valor |
|---|---|---|
| `pdf:open` | `{}` | `{ name, path, data: Uint8Array }` ou `null` (cancelado) |
| `pdf:open-path` | `{ path }` | igual |
| `pdf:pick-files` | `{ title, kind: 'pdf'\|'image'\|'p12', multi }` | `[{ name, path, data }]` (imagens: `data` é dataURL) |
| `pdf:save` | `{ doc, options, saveAs, suggested }` | `{ path, name }` ou `null`. Com `SMOKE_SAVE_PDF`, grava lá sem diálogo |
| `pdf:build` | `{ doc, options }` | `Uint8Array` (o PDF montado, sem gravar) |
| `pdf:extract` | `{ doc, pages: [i...], each: false }` | grava as páginas escolhidas (um arquivo ou um por página) após diálogo; `{ paths }` |
| `pdf:save-images` | `{ files: [{ name, data: dataURL }] }` | pede uma pasta e grava; `{ dir, count }` |
| `pdf:save-text` | `{ text, suggested }` | `{ path }` |
| `pdf:export-docx` | `{ pages: [{ blocks: [{ text, size, bold, italic }] }], suggested }` | `.docx` editável; `{ path }` |
| `pdf:sign-digital` | `{ doc, options, p12: Uint8Array, password, reason, location, name, contact, page, rect: {x,y,w,h} \| null, appearance: dataURL \| null, suggested }` | monta, assina (PKCS#7/PAdES básico) e grava; `{ path, name }` |
| `pdf:verify` | `{ data }` | `[{ name, reason, date, valid, coversWholeDocument }]` |
| `pdf:signatures` | `{ set?: [...] }` | lista salva de assinaturas/rubricas `[{ id, kind, data, w, h }]` (em userData) |
| `pdf:recent` | `{ add?: path }` | `[{ path, name }]` |

## Extensões e detalhes do motor (`pdfedit/engine.js`)

Compatíveis com o contrato acima; a interface pode usá-los quando quiser.

- **Base do documento**: se `sources.main` existe, o motor abre `main` como documento-base e só reordena/remove/insere páginas nele, então
  formulários (AcroForm), marcadores (outline), metadados e anexos sobrevivem. Páginas de outras fontes são copiadas para dentro dele.
  Sem `main`, o PDF é criado do zero. Objetos que ficam sem referência (páginas apagadas, conteúdo trocado por `raster`) são removidos do arquivo.
- **Senhas**: fontes protegidas são abertas com `doc.passwords[fonte]` (RC4 40/128, AES-128, AES-256). Sem senha o erro começa com `SENHA:`
  (a interface deve pedir a senha e repetir a chamada); senha errada devolve `Senha incorreta.`. A senha de proprietário também abre o arquivo.
- **`options.encrypt`**: `{ userPassword, ownerPassword, permissions, algorithm }`. `algorithm` é opcional: `'aes256'` (padrão, V5/R6) ou `'aes128'` (V4/R4).
  `userPassword` vazio = abre sem senha mas com permissões restritas. Arquivos criptografados são gravados sem object streams. Não combina com assinatura digital.
- **`page.raster`**: PNG da página **sem rotação**, cobrindo o CropBox inteiro (largura/altura em pontos × escala). O motor cria uma página nova do mesmo tamanho
  (descarta conteúdo e anotações originais) e desenha a imagem; `rotate` e `objs` continuam valendo por cima.
- **`decor`**: aceita também `range` (string `"1-3,5"` ou array de números 1-based) para limitar as páginas, e `page.noDecor: true` para pular uma página.
  Cabeçalho/rodapé/marca d'água acompanham a rotação da página (ficam de pé). `watermark.angle` é anti-horário (45 = sobe da esquerda para a direita); `watermark.image` (dataURL)
  é escalada para no máximo 70% do menor lado.
- **Campos**: `doc.fields[nome]` — texto: string; caixa de seleção: `true`/`false`; botão de opção: string do valor exportado (ou `false`/`''` para limpar);
  lista suspensa e lista de opções: array de strings (opções novas em lista suspensa a tornam editável). Nomes inexistentes são ignorados.
- **Links** (`link`) continuam sendo anotações mesmo com `options.flatten`. `link.page` é o índice 0-based no documento final.
- **Anotações** (`removeAnnots`): vale também para páginas copiadas de outras fontes; um Popup ligado a uma anotação removida também sai.
- **Texto**: `font` aceita 'Helvetica' | 'Times' | 'Courier' (fontes padrão do PDF, quando o texto cabe em WinAnsi) ou nome de fonte do sistema
  ('Arial', 'Calibri', 'Times New Roman', 'Segoe UI'...); fora do WinAnsi o motor embute uma TTF (Windows: `C:\Windows\Fonts`, `%LOCALAPPDATA%\Microsoft\Windows\Fonts`;
  Linux: `/usr/share/fonts` etc., com Liberation/DejaVu como equivalentes). A linha-base fica em `topo + (altura da linha − 1,12·tamanho)/2 + 0,9·tamanho`.
- **`pdf:verify`**: cada item traz também `location`, `signer` (CN do certificado), `issuer`, `digestOk`, `signatureOk` e `error`.
  `valid` = resumo (digest) confere **e** a assinatura RSA confere; `coversWholeDocument` = o ByteRange vai até o último byte do arquivo.
- **`pdf:sign-digital`**: `page` é 0-based; `rect` em coordenadas de objeto (topo-esquerdo do CropBox, y para baixo); `null` = assinatura invisível.
  Senha errada do certificado: `Senha do certificado incorreta.`
- **`pdf:extract`**: usa `doc.pages[i]` (índices 0-based do modelo); com `each: true` pede uma pasta e grava `<nome>-página-N.pdf`.
