// Testes da Biblioteca (library/): identificadores, citeKey, BibTeX/RIS/CSL-JSON/EndNote, deduplicação, armazenamento,
// citações (ABNT/APA), resolvedores com fixtures gravadas (sem rede) e importação de PDF. LIVE=1 faz uma consulta real.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const lib = require('../library');
const { Library } = lib;
const { resolvers, bibtex, formats, cite, model } = lib;
const ids = require('../src/library-core/identifiers');
const { makeCiteKey } = require('../src/library-core/citekey');

const FIX = path.join(__dirname, 'fixtures', 'library');
const fx = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'biblioteca-test-'));
let n = 0;
const fresh = (opts = {}) => new Library({ dir: path.join(tmp, 'lib' + ++n), backupGapMs: 0, offline: true, ...opts });
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// fetch simulado: rotas por trecho de URL -> { body, status, type }
function mockFetch(routes, seen = []) {
  return async (url, opts = {}) => {
    seen.push({ url, headers: opts.headers || {} });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return { ok: false, status: 404, url, arrayBuffer: async () => Buffer.from('{}') };
    const r = routes[key];
    const status = r.status || 200;
    return { ok: status >= 200 && status < 300, status, url: r.url || url, arrayBuffer: async () => Buffer.from(typeof r.body === 'string' || Buffer.isBuffer(r.body) ? r.body : JSON.stringify(r.body)) };
  };
}
const NATURE = { author: [{ family: 'LeCun', given: 'Yann' }, { family: 'Bengio', given: 'Yoshua' }, { family: 'Hinton', given: 'Geoffrey' }], title: 'Deep learning', type: 'article-journal', issued: { 'date-parts': [[2015, 5]] }, 'container-title': 'Nature', volume: '521', page: '436-444', DOI: '10.1038/nature14539', publisher: 'Springer', issue: '7553' };
const SILVA = { type: 'article-journal', title: 'Aprendizado profundo na educação', author: [{ family: 'Silva', given: 'João Paulo' }, { family: 'Souza', given: 'Maria' }], issued: { 'date-parts': [[2021]] }, 'container-title': 'Revista Brasileira de Educação', volume: '26', issue: '3', page: '100-120', DOI: '10.1234/rbe.2021.1' };

t('identificadores: DOI, arXiv, ISBN, PMID e URL em texto colado', () => {
  const d = ids.detect('Veja https://doi.org/10.1038/nature14539. Também (arXiv:1706.03762v5), ISBN 978-0-306-40615-7 e PMID: 26017442 em https://exemplo.com/a.');
  assert.deepStrictEqual(d.map((x) => x.type + ':' + x.value), ['doi:10.1038/nature14539', 'arxiv:1706.03762v5', 'isbn:9780306406157', 'pmid:26017442', 'url:https://exemplo.com/a']);
  assert.strictEqual(ids.normalizeDoi('doi: 10.1000/ABC(1)2).'), '10.1000/abc(1)2');
  assert.strictEqual(ids.normalizeIsbn('0-306-40615-2'), '9780306406157');
  assert.strictEqual(ids.normalizeIsbn('978-0-306-40615-8'), '');
  assert.deepStrictEqual(ids.parseDate('15 de março de 2021'), { 'date-parts': [[2021, 3, 15]] });
  assert.deepStrictEqual(ids.parseDate('2021-03'), { 'date-parts': [[2021, 3]] });
});

t('citeKey: autor + ano + palavra do título, única e estável', () => {
  const taken = new Set();
  const mk = (it) => { const k = makeCiteKey(it, (x) => taken.has(x)); taken.add(k); return k; };
  assert.strictEqual(mk(SILVA), 'silva2021aprendizado');
  assert.strictEqual(mk(SILVA), 'silva2021aprendizadoa');
  assert.strictEqual(mk(SILVA), 'silva2021aprendizadob');
  assert.strictEqual(mk({ title: 'O Estudo da Água', author: [{ family: 'D\'Ávila', given: 'Ana' }], issued: { 'date-parts': [[2019]] } }), 'davila2019estudo');
  assert.strictEqual(mk({ title: 'Relatório anual', author: [{ literal: 'Organização Mundial da Saúde' }] }), 'organizacaosd' + 'relatorio');
});

const BIB = `
@string{jbe = "Revista Brasileira de Educa{\\c c}{\\~a}o"}
@comment{ignorado}
@article{silva2021aprendizado,
  author = {Silva, Jo{\\~a}o Paulo and Souza, Maria and {Organiza\\c{c}\\~ao Mundial da Sa\\'ude}},
  title = {Aprendizado {Profundo} na {Educa\\c{c}\\~ao}: um estudo de caso {GPU} -- parte 1},
  journal = jbe,
  year = 2021, month = mar,
  volume = {26}, number = {3}, pages = {100--120},
  doi = {10.1234/RBE.2021.1},
  keywords = {educa\\c{c}\\~ao, redes neurais; ensino},
  abstract = "Resumo com \\"aspas\\" e {chaves {aninhadas}} e 50\\% de efeito.",
}
@book{knuth1984,
  author = "Donald E. Knuth",
  title = {The {\\TeX}book},
  publisher = {Addison-Wesley},
  address = {Reading, MA},
  year = {1984},
  isbn = {0-201-13447-0}
}
@inproceedings(vaswani2017, author={Vaswani, Ashish and others}, title={Attention is all you need}, booktitle={NeurIPS}, year=2017, eprint={1706.03762}, archiveprefix={arXiv})
@phdthesis{lima2020, author={Lima, \\'Erico}, title={Tese sobre \\"{u}mlauts e \\ss}, school={USP}, year={2020}}
`;
t('BibTeX: analisa chaves aninhadas, @string, acentos LaTeX e tipos', () => {
  const { items, errors } = bibtex.parseBibtex(BIB);
  assert.strictEqual(errors.length, 0);
  assert.strictEqual(items.length, 4);
  const a = items[0].item;
  assert.strictEqual(a.type, 'article-journal');
  assert.strictEqual(a.title, 'Aprendizado Profundo na Educação: um estudo de caso GPU – parte 1');
  assert.strictEqual(a['container-title'], 'Revista Brasileira de Educação');
  assert.deepStrictEqual(a.author, [{ family: 'Silva', given: 'João Paulo' }, { family: 'Souza', given: 'Maria' }, { literal: 'Organização Mundial da Saúde' }]);
  assert.deepStrictEqual(a.issued, { 'date-parts': [[2021, 3]] });
  assert.strictEqual(a.page, '100-120');
  assert.strictEqual(a.issue, '3');
  assert.strictEqual(a.DOI, '10.1234/rbe.2021.1');
  assert.deepStrictEqual(a.keywords, ['educação', 'redes neurais', 'ensino']);
  assert.ok(a.abstract.includes('chaves aninhadas') && a.abstract.includes('50%'));
  assert.strictEqual(items[1].item.title, 'The TeXbook');
  assert.strictEqual(items[1].item.author[0].family, 'Knuth');
  assert.strictEqual(items[2].item.type, 'paper-conference');
  assert.strictEqual(items[2].item.ext.arxiv, '1706.03762');
  assert.strictEqual(items[3].item.title, 'Tese sobre ümlauts e ß');
  assert.strictEqual(items[3].item.author[0].family, 'Érico'.length ? 'Lima' : '');
  assert.strictEqual(items[3].item.genre, 'Tese (Doutorado)');
  assert.strictEqual(bibtex.latexToUnicode("\\'{\\i}ndice \\c{C}a\\v{s}lav {\\o}ster"), 'índice Çašlav østert'.replace('østert', 'øster'));
});
t('BibTeX: exportar e reimportar preserva os dados (acentos viram LaTeX e voltam)', () => {
  const L = fresh();
  const { items } = bibtex.parseBibtex(BIB);
  const added = items.map((e) => L.add({ item: e.item }).item);
  const out = bibtex.toBibtex(added);
  assert.ok(out.includes('{\\~a}') || out.includes('\\~'), 'acentos escapados');
  assert.ok(out.includes('@article{silva2021aprendizado,'));
  assert.ok(/pages = \{100--120\}/.test(out) && /month = mar/.test(out));
  const back = bibtex.parseBibtex(out).items.map((e) => e.item);
  assert.strictEqual(back.length, added.length);
  for (let i = 0; i < added.length; i++) {
    const a = added[i], b = back[i];
    assert.strictEqual(b.citeKey, a.citeKey);
    assert.strictEqual(b.title, a.title);
    assert.strictEqual(b.type, a.type);
    assert.deepStrictEqual(b.author, a.author);
    assert.deepStrictEqual(b.issued, a.issued);
    assert.strictEqual(b['container-title'], a['container-title']);
    assert.strictEqual(b.DOI, a.DOI);
    assert.strictEqual(b.page, a.page);
    assert.strictEqual(b.abstract, a.abstract);
  }
  const plain = bibtex.toBibtex(added, { latex: false });
  assert.ok(plain.includes('Silva, João Paulo'));
});

t('RIS, CSL-JSON e EndNote XML: roundtrip e importação', () => {
  const L = fresh();
  const a = L.add({ item: { ...NATURE, abstract: 'Resumo', keywords: ['ia', 'redes'], language: 'en' } }).item;
  const b = L.add({ item: { ...SILVA, 'publisher-place': 'São Paulo' } }).item;
  const ris = formats.toRis([a, b]);
  assert.ok(ris.includes('TY  - JOUR') && ris.includes('AU  - LeCun, Yann') && ris.includes('SP  - 436') && ris.includes('EP  - 444'));
  const r = formats.parseRis(ris).items.map((x) => x.item);
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].title, 'Deep learning');
  assert.deepStrictEqual(r[0].author, a.author);
  assert.strictEqual(r[0].page, '436-444');
  assert.deepStrictEqual(r[0].issued, { 'date-parts': [[2015, 5]] });
  assert.deepStrictEqual(r[0].keywords, ['ia', 'redes']);
  assert.strictEqual(r[0].DOI, '10.1038/nature14539');
  assert.strictEqual(r[0].citeKey, a.citeKey);
  assert.strictEqual(r[1]['publisher-place'], 'São Paulo');
  const js = formats.parseCslJson(formats.toCslJson([a, b])).items.map((x) => x.item);
  assert.strictEqual(js[1].title, b.title);
  assert.strictEqual(js[1].citeKey, b.citeKey);
  assert.deepStrictEqual(js[0].author, a.author);
  const en = formats.parseEndnoteXml('<xml><records><record><ref-type name="Journal Article">17</ref-type><contributors><authors><author><style>Silva, João</style></author><author>Souza, Maria</author></authors></contributors><titles><title><style>Um título</style></title><secondary-title>Revista X</secondary-title></titles><periodical><full-title>Revista X</full-title></periodical><pages>10-20</pages><volume>5</volume><number>2</number><dates><year>2020</year></dates><electronic-resource-num>10.1234/abc</electronic-resource-num><keywords><keyword>a</keyword><keyword>b</keyword></keywords></record></records></xml>').items[0].item;
  assert.strictEqual(en.type, 'article-journal');
  assert.deepStrictEqual(en.author[0], { family: 'Silva', given: 'João' });
  assert.strictEqual(en.page, '10-20'); assert.strictEqual(en.issue, '2'); assert.strictEqual(en.DOI, '10.1234/abc'); assert.deepStrictEqual(en.keywords, ['a', 'b']);
  assert.strictEqual(formats.detectFormat(ris), 'ris');
  assert.strictEqual(formats.detectFormat(BIB), 'bibtex');
});

t('deduplicação por DOI, ISBN e título+ano; mesclagem', () => {
  const L = fresh();
  const first = L.add({ item: NATURE });
  assert.ok(first.created);
  const again = L.add({ item: { ...NATURE, title: 'Outro título', DOI: 'https://doi.org/10.1038/NATURE14539' } });
  assert.ok(!again.created && again.duplicate.id === first.item.id);
  assert.ok(!L.add({ item: { title: 'Aprendizado  Profundo na EDUCAÇÃO!', issued: { 'date-parts': [[2021]] } }, onDuplicate: 'return' }).duplicate);
  L.add({ item: SILVA });
  const d3 = L.add({ item: { title: 'aprendizado profundo na educacao', issued: { 'date-parts': [[2021]] }, abstract: 'novo resumo' }, onDuplicate: 'merge' });
  assert.ok(d3.merged && d3.item.abstract === 'novo resumo');
  const b1 = L.add({ item: { type: 'book', title: 'The TeXbook', ISBN: '0-201-13447-0' } });
  const b2 = L.add({ item: { type: 'book', title: 'Outro', ISBN: '978-0-201-13447-6' } });
  assert.ok(!b2.created && b2.duplicate.id === b1.item.id);
  const k = L.add({ item: NATURE, onDuplicate: 'keep' });
  assert.ok(k.created);
  assert.notStrictEqual(k.item.citeKey, first.item.citeKey);
  assert.strictEqual(L.findDuplicates().length, 1);
  L.mergeDuplicates({ ids: [first.item.id, k.item.id] });
  assert.strictEqual(L.list({}).total, 3);
  assert.strictEqual(L.list({ trash: true }).total, 1);
});

t('armazenamento: atômico, backups rotativos, recuperação e releitura externa', () => {
  const dir = path.join(tmp, 'store');
  const L = new Library({ dir, backupGapMs: 0 });
  L.setSettings({ backups: 3 });
  const a = L.add({ item: NATURE }).item;
  for (let i = 0; i < 6; i++) L.update({ id: a.id, patch: { notes: '<p>v' + i + '</p>' } });
  assert.ok(fs.existsSync(path.join(dir, 'library.json')) && fs.existsSync(path.join(dir, 'arquivos')));
  assert.strictEqual(fs.readdirSync(path.join(dir, 'backups')).length, 3);
  assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
  // falha no meio da gravação: o arquivo anterior continua íntegro e não sobra .tmp
  const before = fs.readFileSync(path.join(dir, 'library.json'), 'utf8');
  const realRename = fs.renameSync;
  fs.renameSync = (x, y) => { if (String(y).endsWith('library.json')) { const e = new Error('EIO'); e.code = 'EIO'; throw e; } return realRename(x, y); };
  try { assert.throws(() => L.update({ id: a.id, patch: { notes: 'perdido' } })); } finally { fs.renameSync = realRename; }
  assert.strictEqual(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'), before);
  assert.deepStrictEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
  // arquivo truncado (sincronização interrompida) -> recupera da cópia de segurança
  fs.writeFileSync(path.join(dir, 'library.json'), before.slice(0, 40));
  const L2 = new Library({ dir, backupGapMs: 0 });
  assert.ok(L2.store.recovered && L2.store.recovered.from);
  assert.strictEqual(L2.list({}).total, 1);
  // alteração externa (outro computador/Drive): a instância relê sozinha
  const L3 = new Library({ dir, backupGapMs: 0 });
  const events = [];
  L3.on('change', (e) => events.push(e));
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'));
  data.items[0].title = 'Alterado fora';
  fs.writeFileSync(path.join(dir, 'library.json'), JSON.stringify(data));
  assert.strictEqual(L3.get(a.id).title, 'Alterado fora');
  assert.ok(events.some((e) => e.external));
  // mudar a pasta da biblioteca (com mover)
  const moved = path.join(tmp, 'moved');
  L3.setSettings({ dir: moved, move: true });
  assert.strictEqual(L3.list({}).total, 1);
  assert.ok(fs.existsSync(path.join(moved, 'library.json')));
});

t('consulta: busca sem acento em título/autor/resumo/notas/anotações, filtros e ordenação', () => {
  const L = fresh();
  const a = L.add({ item: { ...NATURE, abstract: 'Redes neurais profundas', tags: ['ia'] } }).item;
  const b = L.add({ item: { ...SILVA, abstract: 'Ensino com tecnologia' } }).item;
  L.update({ id: b.id, patch: { notes: '<p>Lembrar da <b>metodologia qualitativa</b></p>', starred: true, readStatus: 'lendo', rating: 4 } });
  L.addAnnotation({ id: a.id, annotation: { page: 3, text: 'back-propagation', comment: 'importante', rects: [{ x: 1, y: 2, w: 3, h: 4 }] } });
  assert.strictEqual(L.list({ text: 'educacao' }).total, 1);
  assert.strictEqual(L.list({ text: 'LECUN' }).items[0].id, a.id);
  assert.strictEqual(L.list({ text: 'metodologia' }).items[0].id, b.id);
  assert.strictEqual(L.list({ text: 'backpropagation' }).total, 0);
  assert.strictEqual(L.list({ text: 'back-propagation' }).items[0].id, a.id);
  assert.strictEqual(L.list({ text: 'autor:silva ano:2021' }).total, 1);
  assert.strictEqual(L.list({ text: '"redes neurais"' }).total, 1);
  assert.strictEqual(L.list({ starred: true }).total, 1);
  assert.strictEqual(L.list({ tags: ['IA'] }).total, 1);
  assert.strictEqual(L.list({ readStatus: 'lendo' }).items[0].id, b.id);
  assert.deepStrictEqual(L.list({ sort: { by: 'year', dir: 'asc' } }).items.map((i) => i.id), [a.id, b.id]);
  assert.strictEqual(L.list({ light: true }).items[0].annotations, undefined);
  assert.strictEqual(L.listAnnotations({}).length, 1);
  L.setProgress({ id: a.id, page: 2, pages: 10, addMinutes: 5 });
  assert.strictEqual(L.get(a.id).readStatus, 'lendo');
  assert.strictEqual(L.get({ citeKey: b.citeKey }).id, b.id);
  assert.throws(() => L.update({ id: a.id, patch: { citeKey: b.citeKey } }), /em uso/);
  L.remove({ id: a.id });
  assert.strictEqual(L.list({}).total, 1);
  L.restore({ ids: [a.id] });
  assert.strictEqual(L.list({}).total, 2);
});

t('coleções aninhadas, projetos, documentos vinculados e buscas salvas', () => {
  const L = fresh();
  const a = L.add({ item: NATURE }).item, b = L.add({ item: SILVA }).item;
  const root = L.createCollection({ name: 'Tese' });
  const sub = L.createCollection({ name: 'Cap 1', parentId: root.id });
  const sub2 = L.createCollection({ name: 'Cap 2', parentId: root.id });
  L.addToCollection({ ids: [a.id], collectionId: sub.id });
  L.addToCollection({ ids: [b.id], collectionId: sub2.id });
  assert.strictEqual(L.list({ collection: root.id }).total, 2);
  assert.strictEqual(L.list({ collection: root.id, recursive: false }).total, 0);
  assert.throws(() => L.moveCollection({ id: root.id, parentId: sub.id }), /dentro dela/);
  L.moveCollection({ id: sub2.id, parentId: null, index: 0 });
  const tree = L.collectionTree();
  assert.deepStrictEqual(tree.map((c) => c.name), ['Cap 2', 'Tese']);
  assert.deepStrictEqual(tree[1].children.map((c) => c.name), ['Cap 1']);
  const pr = L.createProject({ name: 'Artigo', collections: [sub.id] });
  L.projectAddItems({ id: pr.id, ids: [b.id] });
  assert.strictEqual(L.list({ project: pr.id }).total, 2);
  const docx = path.join(tmp, 'artigo.docx'); fs.writeFileSync(docx, 'x');
  const d = L.linkDocument({ projectId: pr.id, path: docx });
  assert.strictEqual(d.kind, 'docx');
  L.linkDocument({ projectId: pr.id, path: path.join(tmp, 'x.tex') });
  assert.strictEqual(L.getProject(pr.id).documents.length, 2);
  assert.deepStrictEqual(L.projectsForDocument({ path: docx }).map((p) => p.id), [pr.id]);
  assert.strictEqual(L.getProject(pr.id).documents.find((x) => x.kind === 'tex').exists, false);
  const s = L.saveSearch({ name: 'Nature', query: { text: 'nature' } });
  assert.strictEqual(L.runSearch({ id: s.id }).total, 1);
  L.removeCollection({ id: root.id });
  assert.strictEqual(L.get(a.id).collections.length, 0);
  assert.strictEqual(L.getProject(pr.id).collections.length, 0);
  L.removeProject({ id: pr.id });
  assert.strictEqual(L.get(b.id).projects.length, 0);
});

t('citações: ABNT e APA (snapshot), localizador, clusters numéricos e bibliografia', () => {
  const L = fresh();
  const a = L.add({ item: NATURE }).item, b = L.add({ item: SILVA }).item;
  assert.strictEqual(L.bibliography({ ids: [b.id], style: 'abnt', format: 'text' }).text, 'SILVA, João Paulo; SOUZA, Maria. Aprendizado profundo na educação. Revista Brasileira de Educação. v. 26, n. 3, p. 100–120, 2021');
  assert.strictEqual(L.bibliography({ ids: [b.id], style: 'apa', locale: 'en-US', format: 'text' }).text, 'Silva, J. P., & Souza, M. (2021). Aprendizado profundo na educação. Revista Brasileira de Educação, 26(3), 100–120. https://doi.org/10.1234/rbe.2021.1');
  assert.strictEqual(L.cite({ entries: [{ id: b.id, locator: '12' }], style: 'apa', locale: 'en-US', format: 'text' }), '(Silva & Souza, 2021, p. 12)');
  assert.strictEqual(L.cite({ entries: [{ citeKey: a.citeKey }], style: 'abnt', format: 'text' }), '(LeCun; Bengio; Hinton, 2015)');
  assert.ok(/<i>Revista Brasileira de Educação<\/i>|Revista Brasileira/.test(L.bibliography({ ids: [b.id], style: 'apa', format: 'html' }).html));
  assert.ok(L.bibliography({ ids: [b.id], style: 'apa', format: 'rtf' }).rtf.includes('\\uc0'));
  const r = L.citeClusters({ clusters: [{ citationItems: [{ id: b.id }] }, { citationItems: [{ id: a.id }, { id: b.id }] }, { citationItems: [{ id: a.id, locator: '5' }] }], style: 'ieee', format: 'text' });
  assert.deepStrictEqual(r.citations.map((c) => c.text), ['[1]', '[1], [2]', '[2, p. 5]']);
  assert.ok(r.numeric && r.bibliography.entries.length === 2 && r.bibliography.entries[0].id === b.citeKey);
  assert.deepStrictEqual(L.styles().map((s) => s.id), ['abnt', 'apa', 'vancouver', 'ieee', 'chicago-author-date', 'harvard', 'mla', 'nature']);
  for (const s of L.styles()) assert.ok(L.cite({ entries: [{ id: a.id }], style: s.id, format: 'text' }).length > 0, s.id);
  assert.throws(() => L.cite({ entries: [{ id: 'nao-existe' }] }), /não encontrado/);
});

t('resolvedores: DOI (Crossref + OpenAlex), fallback DataCite, arXiv, PubMed, ISBN e URL (fixtures)', async () => {
  const seen = [];
  const oa = JSON.parse(fx('openalex-nature14539.json'));
  oa.abstract_inverted_index = { Deep: [0], learning: [1], allows: [2], 'computational.': [3] };
  oa.best_oa_location = { pdf_url: 'https://exemplo.org/nature14539.pdf' };
  resolvers.setFetch(mockFetch({
    'api.crossref.org/works/10.1038/nature14539': { body: fx('crossref-nature14539.json') },
    'api.openalex.org/works/https://doi.org/10.1038/nature14539': { body: oa },
    'api.crossref.org/works/10.5281/zenodo.3233821': { status: 404, body: '{}' },
    'api.datacite.org/dois/10.5281/zenodo.3233821': { body: fx('datacite-zenodo.json') },
    'api.openalex.org/works/https://doi.org/10.5281': { status: 404, body: '{}' },
    'export.arxiv.org/api/query?id_list=1706.03762': { body: fx('arxiv-1706.03762.xml') },
    'efetch.fcgi': { body: fx('pubmed-26017442.xml') },
    'openlibrary.org/api/books?bibkeys=ISBN:9780262035613': { body: fx('openlibrary-9780262035613.json') },
    'openlibrary.org/api/books?bibkeys=ISBN:9780306406157': { body: '{}' },
    'googleapis.com/books/v1/volumes?q=isbn:9780306406157': { body: { items: [{ volumeInfo: { title: 'Introduction to Topology', subtitle: 'Second Edition', authors: ['Bert Mendelson'], publisher: 'Dover', publishedDate: '1990-06', description: '<p>Um livro.</p>', pageCount: 224, language: 'en', categories: ['Mathematics'] } }] } },
    'search-nature.test/artigo': { body: '<html lang="pt-BR"><head><title>Fallback</title><meta name="citation_title" content="Um &amp; artigo"><meta name="citation_author" content="Silva, Jo&atilde;o"><meta name="citation_author" content="Maria Souza"><meta name="citation_publication_date" content="2020/05/17"><meta name="citation_journal_title" content="Revista Z"><meta name="citation_volume" content="7"><meta name="citation_firstpage" content="11"><meta name="citation_lastpage" content="19"><meta property="og:site_name" content="Site"></head></html>' },
    'api.crossref.org/works?rows': { body: { message: { items: [{ type: 'journal-article', title: ['Deep learning'], DOI: '10.1038/nature14539', author: [{ given: 'Y', family: 'LeCun' }], issued: { 'date-parts': [[2015]] } }] } } },
    'api.openalex.org/works?per-page': { body: { results: [{ id: 'https://openalex.org/W1', title: 'Deep learning', type: 'article', doi: 'https://doi.org/10.1038/nature14539', cited_by_count: 5, publication_year: 2015, authorships: [{ author: { display_name: 'Yann LeCun' } }] }, { id: 'https://openalex.org/W2', title: 'Deep learning in neural networks', type: 'article', publication_year: 2015, cited_by_count: 1, authorships: [] }] } },
  }, seen));
  const r = await resolvers.resolveDoi('https://doi.org/10.1038/NATURE14539');
  assert.strictEqual(r.source, 'crossref');
  const it = r.item;
  assert.strictEqual(it.title, 'Deep learning');
  assert.strictEqual(it.type, 'article-journal');
  assert.strictEqual(it.author.length, 3);
  assert.strictEqual(it['container-title'], 'Nature');
  assert.strictEqual(it.volume, '521');
  assert.strictEqual(it.page, '436-444');
  assert.deepStrictEqual(it.issued['date-parts'][0].slice(0, 2), [2015, 5]);
  assert.strictEqual(it.abstract, 'Deep learning allows computational.');
  assert.strictEqual(it.ext.citedBy, 112383);
  assert.strictEqual(it.ext.oaPdfUrl, 'https://exemplo.org/nature14539.pdf');
  assert.ok(it.ext.referencedWorks.length > 0 && it.ext.relatedWorks.length > 0 && it.ext.openAlexId.startsWith('W'));
  assert.ok(seen.every((s) => /^EditorDeDocumentos\/\d/.test(s.headers['User-Agent']) && !/@/.test(s.headers['User-Agent'])), 'User-Agent sem dados pessoais');
  const dc = await resolvers.resolveDoi('10.5281/zenodo.3233821');
  assert.strictEqual(dc.source, 'datacite');
  assert.ok(dc.item.title && dc.item.author.length && dc.item.issued);
  const ax = (await resolvers.resolveIdentifier('arXiv:1706.03762')).item;
  assert.strictEqual(ax.title, 'Attention Is All You Need');
  assert.strictEqual(ax.author[0].family, 'Vaswani');
  assert.strictEqual(ax.DOI, '10.48550/arxiv.1706.03762');
  assert.ok(ax.abstract.length > 100 && ax.ext.arxiv.startsWith('1706.03762'));
  const pm = (await resolvers.resolveIdentifier('PMID: 26017442')).item;
  assert.ok(pm.title && pm.author.length && pm['container-title'] && pm.issued && pm.ext.pmid === '26017442');
  const bk = (await resolvers.resolveIdentifier('ISBN 978-0-262-03561-3')).item;
  assert.strictEqual(bk.type, 'book');
  assert.ok(/Deep learning/i.test(bk.title) && bk.author.length && bk.publisher);
  const gb = await resolvers.resolveIsbn('0-306-40615-2');
  assert.strictEqual(gb.source, 'googlebooks');
  assert.strictEqual(gb.item.title, 'Introduction to Topology: Second Edition');
  assert.strictEqual(gb.item.abstract, 'Um livro.');
  const u = await resolvers.resolveUrl('https://search-nature.test/artigo');
  assert.strictEqual(u.item.title, 'Um & artigo');
  assert.strictEqual(u.item.type, 'article-journal');
  assert.strictEqual(u.item.author[0].given, 'João');
  assert.strictEqual(u.item.author[1].family, 'Souza');
  assert.strictEqual(u.item.page, '11-19');
  assert.deepStrictEqual(u.item.issued, { 'date-parts': [[2020, 5, 17]] });
  const cands = await resolvers.searchCandidates('deep learning lecun');
  assert.strictEqual(cands.length, 2);
  assert.strictEqual(cands[0].item.DOI, '10.1038/nature14539');
  assert.deepStrictEqual(cands[0].sources, ['crossref', 'openalex']);
  await assert.rejects(resolvers.resolveIdentifier('texto sem nada'), /Nenhum DOI/);
  resolvers.setFetch(async () => { const e = new Error('x'); e.name = 'AbortError'; throw e; });
  await assert.rejects(resolvers.resolveDoi('10.1234/abc', { enrich: false }), /Não encontrei metadados/);
  resolvers.setFetch(null);
});

t('importação: PDF (DOI no texto -> metadados -> arquivo renomeado), .bib e duplicados', async () => {
  const { PDFDocument, StandardFonts } = require('pdf-lib');
  const pdfs = path.join(tmp, 'pdfs'); fs.mkdirSync(pdfs, { recursive: true });
  const mkpdf = async (name, lines) => {
    const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica); const p = d.addPage();
    lines.forEach((l, i) => p.drawText(l, { x: 40, y: 780 - i * 24, font: f, size: 12 }));
    const fp = path.join(pdfs, name); fs.writeFileSync(fp, await d.save()); return fp;
  };
  const p1 = await mkpdf('baixado (3).pdf', ['Deep learning review', 'Published online 27 May 2015  doi: 10.1038/nature14539']);
  const p2 = await mkpdf('sem-doi.pdf', ['Notas de aula sem identificador algum']);
  resolvers.setFetch(mockFetch({ 'api.crossref.org/works/10.1038/nature14539': { body: fx('crossref-nature14539.json') }, 'api.openalex.org': { status: 404, body: '{}' } }));
  const L = fresh({ offline: false });
  const col = L.createCollection({ name: 'Importados' });
  const rep = await L.importFiles({ paths: [p1, p2], collections: [col.id] });
  assert.strictEqual(rep.added, 2);
  const a = L.list({ text: 'deep learning' }).items[0];
  assert.strictEqual(a.DOI, '10.1038/nature14539');
  assert.strictEqual(a.author[0].family, 'LeCun');
  assert.strictEqual(a.files[0].path, 'LeCun et al. 2015 - Deep learning.pdf');
  assert.ok(fs.existsSync(path.join(L.filesDir, a.files[0].path)));
  assert.deepStrictEqual(a.collections, [col.id]);
  assert.ok(a.readingProgress.pages === 1);
  assert.strictEqual(L.readFile({ id: a.id }).subarray(0, 5).toString(), '%PDF-');
  const b = L.list({ text: 'notas de aula' }).items[0];
  assert.ok(b && b.files[0].path.startsWith('Anônimo'));
  const rep2 = await L.importFiles({ paths: [p1] });
  assert.strictEqual(rep2.duplicates, 1);
  assert.strictEqual(L.list({}).total, 2);
  assert.strictEqual(L.get(a.id).files.length, 1);
  const bibFile = path.join(tmp, 'refs.bib'); fs.writeFileSync(bibFile, BIB);
  const rep3 = await L.importFiles({ paths: [bibFile], tags: ['bib'] });
  assert.strictEqual(rep3.added, 4);
  assert.strictEqual(L.get({ citeKey: 'silva2021aprendizado' }).tags[0], 'bib');
  const out = path.join(tmp, 'saida.bib');
  const ex = L.exportBibFile({ path: out, keys: ['silva2021aprendizado', 'knuth1984'] });
  assert.deepStrictEqual(ex.keys, ['silva2021aprendizado', 'knuth1984']);
  assert.ok(fs.readFileSync(out, 'utf8').includes('@book{knuth1984,'));
  L.removeFile({ id: a.id, fileId: a.files[0].id });
  assert.ok(!fs.existsSync(path.join(L.filesDir, 'LeCun et al. 2015 - Deep learning.pdf')));
  resolvers.setFetch(null);
});

t('IPC/preload: lista de métodos consistente e todos existem na Library', () => {
  const pre = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  const m = /Object\.fromEntries\((\[[^\]]*\])\.map/.exec(pre);
  assert.ok(m, 'preload expõe window.api.library');
  assert.deepStrictEqual(JSON.parse(m[1]), lib.METHODS);
  const L = fresh();
  const extra = new Set(['importDialog', 'exportDialog', 'chooseDir']);
  for (const name of lib.METHODS) if (!extra.has(name)) assert.strictEqual(typeof L[name], 'function', name);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'library', 'csl', 'associacao-brasileira-de-normas-tecnicas.csl')));
});

t('Acompanhamento: metas, tempo por dia, data de conclusão e arquivos empacotados', () => {
  const L = fresh();
  assert.deepStrictEqual(L.settings().goals, { weeklyMinutes: 0, yearlyItems: 0 });
  assert.deepStrictEqual(L.setSettings({ goals: { weeklyMinutes: 90, yearlyItems: 4 } }).goals, { weeklyMinutes: 90, yearlyItems: 4 });
  const a = L.add({ item: { type: 'book', title: 'Livro de acompanhamento', author: [{ family: 'Teste', given: 'A' }], issued: { 'date-parts': [[2020]] } } }).item;
  L.setProgress({ id: a.id, page: 2, pages: 10, addMinutes: 7.5 });
  L.setProgress({ id: a.id, page: 3, addMinutes: 2.5 });
  const log = L.stats().readingLog; const vals = Object.values(log);
  assert.strictEqual(vals.length, 1); assert.strictEqual(vals[0], 10);
  assert.strictEqual(L.get(a.id).readStatus, 'lendo');
  L.setProgress({ id: a.id, page: 10 });
  assert.strictEqual(L.get(a.id).readStatus, 'lido'); assert.ok(L.get(a.id).finishedAt > 0);
  assert.strictEqual(L.stats().finished.length, 1);
  const b = L.add({ item: { type: 'book', title: 'Outro livro marcado', author: [{ family: 'Silva', given: 'B' }], issued: { 'date-parts': [[2021]] } } }).item;
  L.update({ id: b.id, patch: { readStatus: 'lido' } });
  assert.ok(L.get(b.id).finishedAt > 0);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  for (const f of ['library.html', 'library.css', 'library.bundle.js', 'library/**']) assert.ok(pkg.build.files.includes(f), `${f} precisa estar no pacote instalado`);
});

t('LIVE: DOI real 10.1038/nature14539 (somente com LIVE=1)', async () => {
  if (process.env.LIVE !== '1') return 'pulado';
  resolvers.setFetch(null);
  const r = await resolvers.resolveIdentifier('10.1038/nature14539');
  console.log('  LIVE ->', r.source, '|', r.item.title, '|', (r.item.author || []).map((a) => a.family).join(', '), '| citedBy', r.item.ext && r.item.ext.citedBy, '| warnings', r.warnings.join(';') || '-');
  assert.strictEqual(r.item.title, 'Deep learning');
  assert.strictEqual(r.item['container-title'], 'Nature');
  assert.ok(r.item.author.length === 3);
  const c = await resolvers.searchCandidates('Deep learning LeCun Bengio Hinton');
  assert.ok(c.length > 0);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { const r = await fn(); console.log((r === 'pulado' ? '- ' : 'ok ') + name + (r === 'pulado' ? ' (pulado)' : '')); } catch (e) { failed++; console.log('FALHOU ' + name + '\n' + (e && e.stack || e)); }
  }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignora */ }
  if (failed) { console.log(failed + ' teste(s) da Biblioteca falharam'); process.exit(1); }
  console.log('Biblioteca: ' + tests.length + ' testes ok');
})();
