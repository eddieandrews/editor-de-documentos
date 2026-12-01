// Citações e bibliografia no .docx, no formato dos campos do Mendeley/Zotero:
//   citação:       campo complexo  ADDIN CSL_CITATION {json}   (o json leva citationItems[].itemData = CSL-JSON)
//   bibliografia:  campo           ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY   (envolto num controle de conteúdo do Editor
//                  com o estilo e as entradas, para voltar a ser um bloco "bibliografia" ao reabrir)
// O resultado visível (texto formatado) fica entre "separate" e "end"; o Editor guarda o estilo em "editorStyle".

const SCHEMA = 'https://github.com/citation-style-language/schema/raw/master/csl-citation.json';

// HTML do citeproc (<i>, <b>, <sup>, <sub>, <span style="font-variant:small-caps">, <div class="csl-...">) -> trechos { text, i, b, sup, sub, sc }
function htmlToRuns(html) {
  let s = String(html || '')
    .replace(/<\/div>\s*<div/gi, '</div> <div')
    .replace(/<br\s*\/?>/gi, '\n');
  const out = [];
  const st = { i: 0, b: 0, sup: 0, sub: 0, sc: 0 };
  const stack = [];
  const re = /<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi;
  let m;
  const decode = (t) => t.replace(/&#38;|&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_x, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_x, n) => String.fromCharCode(parseInt(n, 16)));
  while ((m = re.exec(s))) {
    if (m[4] != null) {
      const text = decode(m[4]);
      if (text) out.push({ text, ...Object.fromEntries(Object.entries(st).filter(([, v]) => v > 0).map(([k]) => [k, true])) });
      continue;
    }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const key = tag === 'i' || tag === 'em' ? 'i' : tag === 'b' || tag === 'strong' ? 'b' : tag === 'sup' ? 'sup' : tag === 'sub' ? 'sub' : tag === 'span' && /small-caps/.test(m[3] || '') ? 'sc' : null;
    if (!closing) {
      if (tag === 'span' || key) stack.push(key);
      if (key) st[key]++;
      if (/^(div|p)$/.test(tag) && /csl-left-margin/.test(m[3] || '')) { /* "[1]" fica antes do texto */ }
    } else if (tag === 'span' || key) {
      const k = stack.pop();
      if (k) st[k]--;
    }
  }
  // junta vizinhos iguais
  const merged = [];
  for (const r of out) {
    const p = merged[merged.length - 1];
    if (p && ['i', 'b', 'sup', 'sub', 'sc'].every((k) => !!p[k] === !!r[k])) p.text += r.text; else merged.push({ ...r });
  }
  return merged;
}
const plainOf = (html) => htmlToRuns(html).map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
const marksOf = (r) => [r.i && { type: 'italic' }, r.b && { type: 'bold' }, r.sup && { type: 'superscript' }, r.sub && { type: 'subscript' }].filter(Boolean);

// atributos do nó "citation" -> JSON do campo
function citationJson(attrs) {
  const items = (attrs.items || []).map((e) => {
    const data = { ...(e.item || {}), id: String(e.id) };
    return {
      id: String(e.id),
      itemData: data,
      ...(e.locator ? { locator: String(e.locator), label: e.label || 'page' } : {}),
      ...(e.prefix ? { prefix: e.prefix } : {}),
      ...(e.suffix ? { suffix: e.suffix } : {}),
      ...(e.suppress ? { 'suppress-author': true } : {}),
      ...(e.citeKey ? { citeKey: e.citeKey } : {}),
    };
  });
  const plain = plainOf(attrs.html);
  return {
    citationID: attrs.cid || `c${Math.random().toString(36).slice(2, 10)}`,
    properties: { formattedCitation: plain, plainCitation: plain, noteIndex: 0 },
    citationItems: items,
    schema: SCHEMA,
    editorStyle: attrs.style || undefined,
    editorHtml: attrs.html || undefined,
  };
}

// instrução do campo -> { kind: 'citation', json } | { kind: 'bibliography' } | null
function parseFieldCode(code) {
  const c = String(code || '').trim();
  if (/CSL_BIBLIOGRAPHY|ZOTERO_BIBL|Mendeley Bibliography/i.test(c) && !/CSL_CITATION/.test(c)) return { kind: 'bibliography' };
  const i = c.indexOf('CSL_CITATION');
  if (i >= 0) {
    const j = c.indexOf('{', i);
    if (j >= 0) {
      let body = c.slice(j);
      const k = body.lastIndexOf('}');
      if (k >= 0) body = body.slice(0, k + 1);
      try { return { kind: 'citation', json: JSON.parse(body) }; } catch { return null; }
    }
  }
  return null;
}

// JSON do campo -> atributos do nó "citation"
function citationAttrs(json, fallbackText) {
  const items = (json.citationItems || []).map((ci, n) => {
    const data = { ...(ci.itemData || {}) };
    const id = String(ci.id != null ? ci.id : data.id != null ? data.id : `item-${n}`);
    data.id = id;
    return {
      id,
      citeKey: ci.citeKey || data['citation-key'] || '',
      item: data,
      locator: ci.locator || '',
      label: ci.label || 'page',
      prefix: ci.prefix || '',
      suffix: ci.suffix || '',
      suppress: !!ci['suppress-author'],
    };
  });
  const p = json.properties || {};
  const text = p.formattedCitation || p.plainCitation || fallbackText || '';
  const html = json.editorHtml != null ? String(json.editorHtml) : String(text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  return { items, html, style: json.editorStyle || '', cid: json.citationID || '' };
}

module.exports = { htmlToRuns, plainOf, marksOf, citationJson, parseFieldCode, citationAttrs, SCHEMA };
