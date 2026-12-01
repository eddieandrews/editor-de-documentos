/*
 * BIBLIOTECA — núcleo de gerenciamento de referências e estudo (processo principal).
 * ===========================================================================================
 * Consumido pelos modos (UI da Biblioteca, leitor de PDF, integrações com Documentos/LaTeX) via
 *   window.api.library.<método>(args)  ->  Promise<valor>   (rejeita com Error(mensagem em português))
 *   window.api.library.onChange(cb)    ->  cb({ kind, ids, at, ... }) em TODAS as janelas/modos
 * Todos os métodos recebem UM objeto de argumentos (ou, quando indicado, uma string).
 *
 * ARMAZENAMENTO
 *   Pasta padrão: <Documentos>\Biblioteca do Editor (Linux: ~/Documentos/Biblioteca do Editor), configurável
 *   (settings().dir / setSettings({ dir, move })). O local escolhido fica em userData/library-settings.json.
 *     library.json       tudo (itens, coleções, projetos, buscas salvas, configurações) — JSON único
 *     arquivos/          PDFs/arquivos anexados, copiados e renomeados "Autor Ano - Título.pdf"
 *     backups/           últimas N versões de library.json (padrão 10, ≥ 60 s entre cópias)
 *   Gravação atômica (tmp + fsync + rename com retry), recuperação automática pela cópia mais recente se o arquivo
 *   estiver corrompido (settings().recovered), e releitura automática se o arquivo mudar no disco (Drive/OneDrive).
 *   Caminhos de arquivos internos são RELATIVOS a arquivos/ (a pasta pode ser movida/sincronizada).
 *
 * ITEM (CSL-JSON + campos do app)
 *   CSL: type (article-journal, book, chapter, paper-conference, thesis, report, webpage, document...), title,
 *     author[]/editor[] ({family,given} | {literal}), issued {'date-parts':[[ano,mês,dia]]}, container-title, volume,
 *     issue, page, DOI, ISBN, ISSN, URL, publisher, publisher-place, abstract, language, edition, accessed, note, genre...
 *   App: id, citeKey (única, estável; ex. silva2021aprendizado), keywords[], tags[], collections[] (ids), projects[] (ids),
 *     starred, readStatus ('não lido'|'lendo'|'lido'), rating 0-5, addedAt, modifiedAt, deletedAt (lixeira),
 *     files[{id,name,path,mime,size,addedAt,external?}], notes (HTML rico),
 *     annotations[{id,fileId,type,page,rects:[{x,y,w,h}],color,text,comment,createdAt,modifiedAt, category?,points?,width?,image?,card?}],
       (leitor) type: highlight|underline|note|ink|area; rects/points em FRAÇÕES (0-1) da página (origem no topo-esquerdo); category: Importante|Dúvida|Definição|Citar;
       ink: points = [[{x,y}...]...] (traços) + width; area: image = miniatura JPEG (data URL); card (Estudo): { front, due(ms), interval(dias), ease, reps, lapses, last }.
 *     readingProgress{page,pages,lastOpened,minutes},
 *     ext{citedBy,oaPdfUrl,openAlexId,arxiv,pmid,topics[],referencedWorks[],relatedWorks[],bibtexType,enrichedAt}.
 *   Coleção: { id, name, parentId|null, color, icon, order, createdAt }   (árvore aninhada)
 *   Projeto: { id, name, description, color, emoji, deadline ('AAAA-MM-DD'), collections[], documents[{id,path,title,kind,addedAt}], createdAt, modifiedAt }
 *     kind: docx | tex | pptx | xlsx | quadro | pdf | other. Itens do projeto = item.projects ∪ itens das coleções do projeto.
 *   Busca salva: { id, name, query }  (query = mesmo objeto de list)
 *
 * MÉTODOS (args -> retorno)
 *   Configurações
 *     settings() -> { dir, filesDir, defaultStyle ('abnt'), defaultLocale ('pt-BR'), backups, renameFiles, autoEnrich, watchFolders[], recovered }
 *     setSettings({ dir?, move?, defaultStyle?, defaultLocale?, backups?, renameFiles?, autoEnrich?, watchFolders? }) -> settings
 *     stats() -> { items, trash, collections, projects, annotations, withFile, unread, rev }
 *     chooseDir() -> { dir } | { canceled }          backups() / restoreBackup({ file })
 *   Itens
 *     list(q) -> { total, items[] }   q: { text, tags[], anyTag, collection, recursive(true), unfiled, project, readStatus,
 *        starred, type, year, yearFrom, yearTo, author, minRating, hasFile, hasAnnotations, hasNotes, trash, ids[],
 *        sort: 'addedAt'|'modifiedAt'|'title'|'author'|'year'|'citeKey'|'rating'|'lastOpened'|'journal'|'relevance' | { by, dir:'asc'|'desc' },
 *        limit, offset, light (sem notas/anotações: traz annotationCount/hasNotes) }
 *        text: busca sem acento em título/autores/resumo/notas/anotações/tags/DOI/citeKey; aspas = frase;
 *        prefixos: autor: título: ano: tag: doi: revista: notas: resumo: anotações:
 *     get(id | { id } | { citeKey }) -> item | null          getMany({ ids }) -> item[]
 *     byCiteKeys({ keys }) -> { items, missing[] }
 *     add({ item, collections?, tags?, projects?, onDuplicate: 'return'(padrão)|'merge'|'keep' }) -> { item, created, duplicate, merged? }
 *        (duplicado = mesmo DOI, ISBN, arXiv ou título normalizado + ano; citeKey é gerada/única automaticamente)
 *     addMany({ items[], ...opções de add }) -> resultado[]
 *     update({ id, patch }) -> item     (patch parcial; ext é mesclado; citeKey duplicada -> erro)   updateMany({ ids, patch })
 *     remove({ id | ids, permanent? }) -> lixeira (ou exclusão definitiva + arquivos)   restore({ ids })   emptyTrash()
 *     tags() -> [{ tag, count }]   addTags/removeTags({ ids, tags })   renameTag({ from, to })
 *     findDuplicates() -> [[id,...]]   mergeDuplicates({ ids: [manter, ...outros] }) -> item
 *   Leitura / anotações
 *     addAnnotation({ id, annotation }) -> anotação   updateAnnotation({ id, annotationId, patch })   removeAnnotation({ id, annotationId })
 *     listAnnotations(q como em list) -> [{ itemId, citeKey, title, annotation }]
 *     setProgress({ id, page?, pages?, addMinutes? }) -> readingProgress (marca "lendo"/"lido" automaticamente)
 *   Coleções
 *     collections() -> plano com count   collectionTree() -> árvore com children[]
 *     createCollection({ name, parentId?, color?, icon? })   updateCollection({ id, name?, color?, icon? })
 *     moveCollection({ id, parentId (null=raiz), index? })   removeCollection({ id, deleteItems? })
 *     addToCollection({ ids, collectionId })   removeFromCollection({ ids, collectionId })
 *   Projetos
 *     projects() -> [{..., itemCount}]   getProject(id|{id}) -> { ..., documents[{...,exists}], itemIds[] }
 *     createProject({ name, description?, color?, collections? })   updateProject({ id, name?, description?, color?, collections? })   removeProject({ id })
 *     projectAddItems/projectRemoveItems({ id, ids })   projectAddCollection/projectRemoveCollection({ id, collectionId })
 *     linkDocument({ projectId, path, title?, kind? }) -> doc    unlinkDocument({ projectId, path | docId })
 *     projectsForDocument({ path, includeParents? }) -> [{ id, name }]   (descobrir referências do arquivo aberto)
 *   Buscas salvas
 *     searches()   saveSearch({ id?, name, query })   removeSearch({ id })   runSearch({ id }) -> como list
 *   Arquivos
 *     attachFile({ id, path, name?, copy(true), rename? }) -> file   attachBuffer({ id, name, data(Uint8Array) })
 *     removeFile({ id, fileId, deleteFromDisk(true), keepAnnotations? })   renameFiles({ ids })
 *     filePath({ id, fileId? }) -> caminho absoluto (padrão: 1º PDF)   readFile({ id, fileId? }) -> Uint8Array (para o leitor)
 *     openFile / revealFile({ id, fileId? })   downloadOaPdf({ id }) (baixa ext.oaPdfUrl e anexa)
 *   Metadados online (timeouts 12 s; UA "EditorDeDocumentos/<versão>", sem dados pessoais)
 *     detectIdentifiers(text | { text }) -> [{ type: doi|arxiv|isbn|pmid|url, value }]
 *     resolveIdentifier(text | { text, enrich? }) -> { type, value, item, source, warnings, duplicateId }  (NÃO adiciona)
 *        DOI: Crossref -> DataCite -> doi.org (CSL-JSON) + OpenAlex (resumo, citações, OA PDF, referências, relacionados);
 *        arXiv: API arXiv; PMID: PubMed E-utilities; ISBN: OpenLibrary -> Google Books; URL: meta tags (citation_*, og:, DC.*, JSON-LD)
 *     addFromIdentifier({ text, collections?, tags?, projects?, onDuplicate? }) -> como add + { source, type, warnings }
 *     searchCandidates(query | { query, limit }) -> [{ item, source, sources[], duplicateId }]  (Crossref + OpenAlex)
 *     enrich({ id }) -> { enriched, item }   (OpenAlex)
     relatedWorks({ id, kind: 'related'|'references', limit }) -> [{ item, source, sources[], duplicateId }]  (obras do OpenAlex ligadas ao item)
 *   Importação / exportação
 *     importFiles({ paths[], collections?, tags?, projects?, offline? }) -> { report[{path,status,id,title}], added, duplicates, errors }
 *        PDF: extrai DOI/arXiv/ISBN/título do PDF, resolve metadados, copia e renomeia; .bib/.ris/.json/.xml(EndNote): importa referências;
 *        pastas: varre PDFs. importFolder({ dir, recursive }) ; importText({ text, filename?, collections?, ... }); importDialog({ folder? })
 *     exportItems({ format: 'bibtex'|'ris'|'csl-json', ids?|keys?|collectionId?|projectId?|query?, path?, latex(true) }) -> { text, count, path, keys[] }
 *     exportBibFile({ path, projectId|collectionId|ids|keys }) -> grava .bib com citeKeys estáveis (sincronização LaTeX)
 *     exportDialog({ format, ...seleção })
 *   Citações (citeproc-js; estilos em library/csl/)
 *     styles() -> [{ id, title, numeric, defaultLocale }]  ids: abnt, apa, vancouver, ieee, chicago-author-date, harvard, mla, nature
 *        (style também aceita caminho de .csl ou XML CSL). locale: 'pt-BR' | 'en-US'. format: 'html' | 'text' | 'rtf'.
 *     cite({ entries: [{ id|citeKey|item, locator?, label?('page'), prefix?, suffix?, 'suppress-author'?, 'author-only'? }], style?, locale?, format? }) -> string
 *     bibliography({ ids|keys|items, style?, locale?, format? }) -> { entries[{id,text}], text, html, rtf?, bibliographyOptions }
 *     citeClusters({ clusters: [{ id?, citationItems: [entry] }], style, locale, format })
 *        -> { citations: [{ id, text }], bibliography, numeric }   // clusters na ORDEM do documento: numeração/“ibid.” corretas
 *
 * EVENTOS  onChange(cb): { kind: 'items'|'collections'|'projects'|'searches'|'settings'|'all', ids[], at, external? }
 *
 * PROCESSO PRINCIPAL / TESTES
 *   const { Library } = require('./library')   new Library({ dir, settingsFile?, defaultDir?, shell?, offline?, backupGapMs? })
 *   Os mesmos métodos existem como funções síncronas/assíncronas na instância (library/core.js). Resolvedores de rede aceitam
 *   require('./library').resolvers.setFetch(fn) para injetar fetch (os testes usam fixtures gravadas em scripts/fixtures/library).
 * Módulos puros úteis ao renderer: src/library-core/identifiers.js (detect, normalizeDoi/Isbn, parseDate), citekey.js.
 */
'use strict';
const { Library, fileBaseName, DEFAULT_SETTINGS } = require('./core');
const register = require('./ipc');

module.exports = {
  Library,
  createLibrary: (opts) => new Library(opts),
  register,
  METHODS: register.METHODS,
  DEFAULT_SETTINGS,
  fileBaseName,
  model: require('./model'),
  bibtex: require('./bibtex'),
  formats: require('./formats'),
  resolvers: require('./resolvers'),
  cite: require('./cite'),
  pdfmeta: require('./pdfmeta'),
  store: require('./store'),
};
