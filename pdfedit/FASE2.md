# Fase 2 do modo PDF: regras comuns para quem implementa uma ferramenta

App: Electron em C:\Users\eddie\Clones\word-clone (Windows; PowerShell e Git Bash). Textos da interface e
comentários em português do Brasil. Tema do modo PDF: cereja (--accent #A4133C, --accent-dark #800F2F,
--accent-hover #C9184A, --accent-soft #FFE3E8). O visual deve ser de app premium (estilo Adobe Acrobat).

Leia antes de começar:
- pdfedit/MODELO.md: modelo do documento, opções de salvamento e canais IPC `pdf:*` (motor pronto e testado
  em pdfedit/engine.js; teste em scripts/pdf-test.js).
- src/pdf/API.md: o objeto `ctx` que cada ferramenta recebe (core em src/pdf/core.js).
- src/pdf/tools/index.js: registro das ferramentas. Cada ferramenta é `src/pdf/tools/<id>.js` e exporta
  `{ id, label, icon, color, order, open(panelEl, ctx), close?() }`. As ferramentas da fase 2 já existem
  como "em breve"; substitua o arquivo da SUA ferramenta, sem mudar `id`.
- src/pdf/tools/edit.js e comment.js: exemplos completos de ferramenta.

Regras de propriedade (vários agentes trabalham ao mesmo tempo):
- Edite só os arquivos listados no seu briefing. NÃO edite src/pdf/core.js, view.js, interact.js, main.js,
  pdf.html, pdf.css, src/icons.js, tools/index.js nem pdfedit/engine.js.
- Se precisar de algo no core ou no motor, prefira resolver no seu módulo. Se for impossível, faça a menor
  mudança possível e aditiva (uma função nova exportada, sem mudar as existentes) e cite no relatório.
- CSS: injete um `<style>` uma única vez a partir do seu módulo (a CSP permite estilos inline) e use
  classes com prefixo `pdf-<id>-`.
- Ícones novos: SVG inline no seu módulo (traço de 1,5px, 20px, no estilo de src/icons.js).
- Ligar no `ctx`: use `ctx.hooks` (ex.: `ctx.hooks.stampMenu`, `ctx.hooks.signMenu`) quando o briefing
  pedir.

Testes (obrigatórios):
- Crie `smoke-pdf-<id>.js` copiando o padrão de smoke-pdf.js. Rode com `node scripts/build.js` e depois
  `node scripts/smoke-run.js pdf-<id>`. Cada modo tem perfil próprio e salva em `SMOKE_SAVE_PDF`
  (%TEMP%\smoke-salvo-pdf-<id>.pdf). Verifique o arquivo salvo de verdade com pdf-lib ou pdfjs no processo
  principal, não só o estado da interface.
- Outros agentes também rodam `node scripts/build.js` ao mesmo tempo. Se o build falhar por erro em arquivo
  de outro agente, espere um pouco e tente de novo; não conserte o arquivo dele.
- Faça capturas da janela (`win.webContents.capturePage()` → PNG em %TEMP%\pdf-shots\<id>-*.png), olhe
  com a ferramenta Read e refine o visual até ficar caprichado.
- No fim, rode também `node scripts/smoke-run.js pdf` para confirmar que o modo base continua passando.
- Grave scripts que alteram arquivos com a ferramenta Write, não com heredoc do bash (barras invertidas se
  corrompem). Não gere instaladores. Não rode npm install.

Relatório final (conciso): arquivos, recursos implementados, resultado dos testes, caminhos das capturas,
qualquer mudança fora dos seus arquivos e lacunas conhecidas.
