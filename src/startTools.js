// Ferramentas da tela inicial. Os logotipos vêm de src/logos.js (via src/icons.js: docApp, sheetApp, ...) e as cores
// de cada ferramenta de src/theme.js (variáveis --app-*).
export const TOOLS = [
  {
    id: 'word', nome: 'Documentos', icon: 'docApp', mode: 'word', ext: '.docx', cor: 'var(--app-word, #0E6B73)',
    desc: 'Editor de texto com formatação visual, páginas, tabelas e imagens. Abre e salva arquivos .docx.',
    store: 'editor-recent', draft: 'editor-draft', item: 'Documento',
    novo: [{ label: 'Documento em branco', payload: { fresh: true } }],
    abrir: { action: 'open' }, openItem: (p) => ({ open: p }),
  },
  {
    id: 'sheet', nome: 'Planilhas', icon: 'sheetApp', mode: 'sheet', ext: '.xlsx', cor: 'var(--app-sheet, #4B7A2B)',
    desc: 'Planilhas com fórmulas em português, formatação, gráficos e filtros. Abre e salva .xlsx e .csv.',
    store: 'sheet-recent', draft: 'sheet-draft', item: 'Pasta de trabalho',
    novo: [{ label: 'Pasta de trabalho em branco', payload: {} }],
    abrir: { action: 'open' }, openItem: (p) => ({ open: p }),
  },
  {
    id: 'slides', nome: 'Apresentações', icon: 'slidesApp', mode: 'slides', ext: '.pptx', cor: 'var(--app-slides, #A5620B)',
    desc: 'Slides com temas, formas, imagens, transições e modo do apresentador. Abre e salva .pptx.',
    store: 'slides-recent', draft: 'slides-draft', item: 'Apresentação',
    novo: [{ label: 'Apresentação em branco', payload: {} }],
    abrir: { action: 'open' }, openItem: (p) => ({ open: p }),
  },
  {
    id: 'latex', nome: 'LaTeX', icon: 'latexApp', mode: 'latex', cor: 'var(--app-latex, #4A57A6)',
    desc: 'Projetos LaTeX com código e PDF lado a lado, compilação automática, SyncTeX e integração com o GitHub.',
    item: 'Projeto',
    novo: [
      { label: 'Projeto em branco', payload: { action: 'new', template: 'blank' } },
      { label: 'Projeto de exemplo', payload: { action: 'new', template: 'example' } },
      { label: 'Importar do GitHub', payload: { action: 'github' } },
      { label: 'Enviar .zip', payload: { action: 'zip' } },
    ],
    abrir: { action: 'open-folder' }, abrirLabel: 'Abrir pasta…', openItem: (p) => ({ root: p }),
  },
  {
    id: 'pdf', nome: 'PDF', icon: 'pdfApp', mode: 'pdf', ext: '.pdf', cor: 'var(--app-pdf, #A4133C)',
    desc: 'Abra, edite, comente, preencha, assine, organize, combine e proteja PDFs.',
    item: 'PDF', channel: 'pdf:recent',
    novo: [{ label: 'Criar PDF', payload: { action: 'create' } }],
    abrir: { action: 'open' }, openItem: (p) => ({ open: p }),
  },
  {
    id: 'board', nome: 'Quadro branco', icon: 'boardApp', mode: 'board', ext: '.quadro', cor: 'var(--app-board, #7B3F8E)',
    desc: 'Área infinita para desenhar, escrever e organizar ideias. Salva arquivos .quadro.',
    item: 'Quadro', channel: 'board:recent',
    novo: [{ label: 'Quadro em branco', payload: {} }],
    abrir: { action: 'open' }, openItem: (p) => ({ open: p }),
  },
  {
    id: 'library', nome: 'Biblioteca', icon: 'libraryApp', mode: 'library', cor: 'var(--app-library, #1A6FB0)',
    desc: 'Reúna artigos, livros e PDFs, organize em projetos e coleções, leia, anote e cite em qualquer estilo.',
    item: 'Projeto', projectsOf: 'library',
    novo: [
      { label: 'Novo projeto', payload: { action: 'new-project' } },
      { label: 'Adicionar referência', payload: { action: 'add' } },
    ],
    abrir: { action: 'open' }, abrirLabel: 'Abrir a Biblioteca', openItem: (p) => ({ project: p }),
  },
];

export const iconHtml = (t) => `<i data-icon="${t.icon}"></i>`;
