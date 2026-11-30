// Idioma da planilha: fórmulas como no Excel em português (=SOMA(A1:A3;2) e vírgula decimal),
// guardadas internamente em inglês (como no arquivo .xlsx), entrada de valores e formatos de número.
import { HyperFormula } from 'hyperformula';
import ptPT from 'hyperformula/i18n/languages/ptPT';
import * as numfmt from 'numfmt';

const LANG = ptPT.default || ptPT;
try { HyperFormula.registerLanguage('ptPT', LANG); } catch { /* já registrado */ }

// nomes de função EN <-> PT (o pacote "ptPT" do HyperFormula usa os nomes do Excel em português do Brasil)
const EN2PT = { ...LANG.functions, UNIQUE: 'ÚNICO', FILTER: 'FILTRO', IFS: 'SES' };
const PT2EN = {};
for (const [en, pt] of Object.entries(EN2PT)) PT2EN[pt.toUpperCase()] = en;
// também aceitamos o nome em inglês digitado direto
const isFn = (name) => !!(PT2EN[name] || EN2PT[name]);

const IDENT = /[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_.]*/y;

// percorre a fórmula separando textos entre aspas e nomes entre apóstrofos (nomes de planilha)
function transform(f, onIdent, onChar) {
  let out = '';
  let i = 0;
  while (i < f.length) {
    const c = f[i];
    if (c === '"') { const j = f.indexOf('"', i + 1); const end = j < 0 ? f.length : j + 1; out += f.slice(i, end); i = end; continue; }
    if (c === "'") { const j = f.indexOf("'", i + 1); const end = j < 0 ? f.length : j + 1; out += f.slice(i, end); i = end; continue; }
    IDENT.lastIndex = i;
    const m = IDENT.exec(f);
    if (m && (i === 0 || !/[A-Za-zÀ-ÿ0-9_.$]/.test(f[i - 1]))) {
      let j = i + m[0].length;
      while (f[j] === ' ') j++;
      out += onIdent(m[0], f[j] === '(');
      i += m[0].length;
      continue;
    }
    out += onChar(c, f, i);
    i++;
  }
  return out;
}

// fórmula digitada (português) -> interna (inglês)
export function toEN(formula) {
  return transform(formula, (id, call) => {
    const up = id.toUpperCase();
    if (call) return PT2EN[up] || (EN2PT[up] ? up : id);
    if (up === 'VERDADEIRO' || up === 'TRUE') return 'TRUE()';
    if (up === 'FALSO' || up === 'FALSE') return 'FALSE()';
    return id;
  }, (c, f, i) => {
    if (c === ';') return ',';
    // vírgula entre algarismos = decimal
    if (c === ',' && /\d/.test(f[i - 1] || '') && /\d/.test(f[i + 1] || '')) return '.';
    if (c === ',') return ','; // (vírgula solta em fórmula pt: trata como separador também)
    return c;
  });
}

// fórmula interna (inglês) -> exibida (português)
export function toPT(formula) {
  return transform(formula, (id, call) => {
    const up = id.toUpperCase();
    if (call) {
      if ((up === 'TRUE' || up === 'FALSE')) return up === 'TRUE' ? 'VERDADEIRO' : 'FALSO';
      return EN2PT[up] || id;
    }
    return id;
  }, (c, f, i) => {
    if (c === ',') return ';';
    if (c === '.' && /\d/.test(f[i - 1] || '') && /\d/.test(f[i + 1] || '')) return ',';
    return c;
  }).replace(/(VERDADEIRO|FALSO)\(\)/g, '$1');
}

export function fnNames() { return Object.values(EN2PT).sort(); }
export { isFn };

// ---------- erros ----------
const ERR = { VALUE: '#VALOR!', NAME: '#NOME?', NA: '#N/D', NUM: '#NÚM!', DIV_BY_ZERO: '#DIV/0!', REF: '#REF!', NULL: '#NULO!', CYCLE: '#REF!', SPILL: '#DESPEJAR!', LIC: '#LIC!', ERROR: '#ERRO!' };
export function errorText(e) { return ERR[e.type] || e.value || '#ERRO!'; }

// ---------- entrada de valores digitados ----------
// devolve { value, format } — value: número, booleano, texto ou "=fórmula" (em inglês)
export function parseInput(text) {
  const t = String(text);
  if (t === '') return { value: null };
  if (t.startsWith('=') && t.length > 1) return { value: `=${toEN(t.slice(1))}` };
  if (t.startsWith("'")) return { value: `'${t.slice(1)}`, text: true };
  const s = t.trim();
  const up = s.toUpperCase();
  if (up === 'VERDADEIRO') return { value: true };
  if (up === 'FALSO') return { value: false };
  // moeda: R$ 1.234,56
  let m = s.match(/^(-?)R\$\s*(-?[\d.]+(?:,\d+)?)$/);
  if (m && num(m[2]) !== null) return { value: (m[1] ? -1 : 1) * num(m[2]), format: '"R$" #,##0.00' };
  // porcentagem: 12,5%
  m = s.match(/^(-?[\d.]+(?:,\d+)?)\s*%$/);
  if (m && num(m[1]) !== null) { const v = num(m[1]); return { value: v / 100, format: Number.isInteger(v) ? '0%' : '0.00%' }; }
  // data: 25/12/2024 ou 25/12/24 (com hora opcional)
  m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const d = +m[1]; const mo = +m[2]; let y = m[3] ? +m[3] : new Date().getFullYear();
    if (y < 100) y += y < 30 ? 2000 : 1900;
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
      const serial = dateSerial(y, mo, d) + (m[4] ? (+m[4] * 3600 + +m[5] * 60 + +(m[6] || 0)) / 86400 : 0);
      return { value: serial, format: m[4] ? 'dd/mm/yyyy hh:mm' : 'dd/mm/yyyy' };
    }
  }
  // hora: 14:30
  m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m && +m[1] < 24) return { value: (+m[1] * 3600 + +m[2] * 60 + +(m[3] || 0)) / 86400, format: m[3] ? 'hh:mm:ss' : 'hh:mm' };
  const n = num(s);
  if (n !== null) return { value: n };
  return { value: /^[+-]?\d/.test(s) || /^=/.test(s) ? `'${t}` : t };
}
// número no formato brasileiro (1.234,56) ou simples (1234.56 / 1e3)
export function num(s) {
  s = String(s).trim();
  if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return +s.replace(/\./g, '').replace(',', '.');
  if (/^[+-]?\d+(,\d+)?$/.test(s)) return +s.replace(',', '.');
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return +s;
  return null;
}
export function dateSerial(y, m, d) { return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000); }

// ---------- exibição ----------
const LOCALE = { locale: 'pt-BR' };
export function formatValue(v, fmt) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'object' && v.type) return errorText(v);
  if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
  if (typeof v === 'number') {
    if (fmt && fmt !== 'General') { try { return numfmt.format(fmt, v, LOCALE); } catch { /* formato inválido */ } }
    return generalNumber(v);
  }
  if (fmt === '@') return String(v);
  return String(v);
}
// "Geral": até ~11 dígitos, vírgula decimal, sem separador de milhar (como o Excel)
export function generalNumber(v) {
  if (!Number.isFinite(v)) return '#NÚM!';
  if (v !== 0 && (Math.abs(v) >= 1e11 || Math.abs(v) < 1e-9)) return v.toExponential(5).replace('.', ',').replace(/e\+?/, 'E+').replace('E+-', 'E-');
  let s = String(+v.toPrecision(11));
  if (/e/.test(s)) s = v.toFixed(10).replace(/0+$/, '');
  return s.replace('.', ',');
}
// valor bruto para a barra de fórmulas
export function editText(raw, fmt) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw.startsWith('=') ? `=${toPT(raw.slice(1))}` : raw.startsWith("'") ? raw : raw;
  if (typeof raw === 'boolean') return raw ? 'VERDADEIRO' : 'FALSO';
  if (typeof raw === 'number') {
    if (fmt && /[dmyhs]/i.test(fmt.replace(/"[^"]*"/g, '')) && !/0/.test(fmt)) return numfmt.format(/h/.test(fmt) && !/d/.test(fmt) ? 'hh:mm:ss' : /h/.test(fmt) ? 'dd/mm/yyyy hh:mm:ss' : 'dd/mm/yyyy', raw, LOCALE);
    if (fmt && /%/.test(fmt)) return `${generalNumber(raw * 100)}%`;
    return generalNumber(raw);
  }
  return String(raw);
}
export const isDateFormat = (fmt) => !!fmt && /[dmyh]/i.test(fmt.replace(/"[^"]*"/g, '')) && !/0[.,]0|#/.test(fmt);

// formatos prontos da faixa de opções (códigos do Excel)
export const FORMATS = [
  { id: 'General', label: 'Geral' },
  { id: '0.00', label: 'Número' },
  { id: '"R$" #,##0.00', label: 'Moeda' },
  { id: '_-"R$" * #,##0.00_-;-"R$" * #,##0.00_-;_-"R$" * "-"??_-;_-@_-', label: 'Contábil' },
  { id: 'dd/mm/yyyy', label: 'Data Abreviada' },
  { id: 'dddd, d" de "mmmm" de "yyyy', label: 'Data Completa' },
  { id: 'hh:mm:ss', label: 'Hora' },
  { id: '0%', label: 'Porcentagem' },
  { id: '# ?/?', label: 'Fração' },
  { id: '0.00E+00', label: 'Científico' },
  { id: '@', label: 'Texto' },
];

// ---------- endereços ----------
export function colName(c) { let s = ''; c++; while (c > 0) { const r = (c - 1) % 26; s = String.fromCharCode(65 + r) + s; c = Math.floor((c - 1) / 26); } return s; }
export function colIndex(name) { let c = 0; for (const ch of name.toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; }
export const addr = (r, c) => `${colName(c)}${r + 1}`;
export function parseAddr(a) { const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(a.trim()); return m ? { r: +m[2] - 1, c: colIndex(m[1]) } : null; }
export function parseRange(s) {
  const [a, b] = s.split(':');
  const p = parseAddr(a);
  const q = b ? parseAddr(b) : p;
  if (!p || !q) return null;
  return { r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c), r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c) };
}
export const rangeText = (g) => (g.r1 === g.r2 && g.c1 === g.c2 ? addr(g.r1, g.c1) : `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}`);

// ---------- biblioteca de funções (menus da guia Fórmulas e dicas ao digitar) ----------
const SUPPORTED = new Set(HyperFormula.getRegisteredFunctionNames('enGB'));
export const ptName = (en) => EN2PT[en] || en;
export const FN_CATS = {
  'Financeira': ['NPV', 'IRR', 'PMT', 'PV', 'FV', 'RATE', 'NPER', 'IPMT', 'PPMT', 'XNPV', 'SLN', 'DB', 'DDB'],
  'Lógica': ['IF', 'IFS', 'AND', 'OR', 'NOT', 'XOR', 'IFERROR', 'IFNA', 'SWITCH', 'TRUE', 'FALSE'],
  'Texto': ['CONCATENATE', 'TEXTJOIN', 'LEFT', 'RIGHT', 'MID', 'LEN', 'TRIM', 'UPPER', 'LOWER', 'PROPER', 'SUBSTITUTE', 'REPLACE', 'FIND', 'SEARCH', 'TEXT', 'VALUE', 'REPT', 'EXACT', 'CHAR', 'CODE', 'CLEAN'],
  'Data e Hora': ['TODAY', 'NOW', 'DATE', 'TIME', 'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND', 'WEEKDAY', 'WEEKNUM', 'NETWORKDAYS', 'WORKDAY', 'EDATE', 'EOMONTH', 'DATEDIF', 'DAYS', 'DATEVALUE', 'YEARFRAC'],
  'Pesquisa e Referência': ['VLOOKUP', 'HLOOKUP', 'XLOOKUP', 'INDEX', 'MATCH', 'XMATCH', 'CHOOSE', 'ROW', 'COLUMN', 'ROWS', 'COLUMNS', 'OFFSET', 'INDIRECT', 'ADDRESS', 'HYPERLINK', 'TRANSPOSE', 'UNIQUE', 'FILTER', 'SORT'],
  'Matemática e Trigonometria': ['SUM', 'SUMIF', 'SUMIFS', 'SUMPRODUCT', 'PRODUCT', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'TRUNC', 'INT', 'MOD', 'ABS', 'POWER', 'SQRT', 'PI', 'RAND', 'RANDBETWEEN', 'CEILING', 'FLOOR', 'EXP', 'LN', 'LOG', 'LOG10', 'SIN', 'COS', 'TAN', 'SUBTOTAL'],
  'Estatística': ['AVERAGE', 'AVERAGEIF', 'AVERAGEIFS', 'MEDIAN', 'MODE', 'MAX', 'MIN', 'MAXIFS', 'MINIFS', 'COUNT', 'COUNTA', 'COUNTIF', 'COUNTIFS', 'COUNTBLANK', 'STDEV', 'STDEV.S', 'STDEV.P', 'VAR', 'LARGE', 'SMALL', 'RANK', 'CORREL', 'PERCENTILE', 'QUARTILE'],
  'Informações': ['ISBLANK', 'ISERROR', 'ISNUMBER', 'ISTEXT', 'ISNA', 'ISLOGICAL', 'ISEVEN', 'ISODD', 'NA', 'N', 'TYPE'],
};
for (const k of Object.keys(FN_CATS)) FN_CATS[k] = FN_CATS[k].filter((f) => SUPPORTED.has(f));
export const allFunctions = () => [...SUPPORTED].map((en) => ({ en, pt: ptName(en) })).sort((a, b) => a.pt.localeCompare(b.pt, 'pt-BR'));
// argumentos (como no Excel em português) das funções mais usadas
export const FN_HINTS = {
  SUM: 'núm1; [núm2]; ...', AVERAGE: 'núm1; [núm2]; ...', MAX: 'núm1; [núm2]; ...', MIN: 'núm1; [núm2]; ...', COUNT: 'valor1; [valor2]; ...', COUNTA: 'valor1; [valor2]; ...',
  IF: 'teste_lógico; [valor_se_verdadeiro]; [valor_se_falso]', IFS: 'teste_lógico1; valor_se_verdadeiro1; ...', AND: 'lógico1; [lógico2]; ...', OR: 'lógico1; [lógico2]; ...', NOT: 'lógico', IFERROR: 'valor; valor_se_erro',
  VLOOKUP: 'valor_procurado; matriz_tabela; núm_índice_coluna; [procurar_intervalo]', HLOOKUP: 'valor_procurado; matriz_tabela; núm_índice_lin; [procurar_intervalo]',
  XLOOKUP: 'pesquisa_valor; pesquisa_matriz; matriz_retorno; [se_não_encontrada]; [modo_correspondência]; [modo_pesquisa]',
  INDEX: 'matriz; núm_linha; [núm_coluna]', MATCH: 'valor_procurado; matriz_procurada; [tipo_correspondência]',
  SUMIF: 'intervalo; critérios; [intervalo_soma]', SUMIFS: 'intervalo_soma; intervalo_critérios1; critérios1; ...', COUNTIF: 'intervalo; critérios', COUNTIFS: 'intervalo_critérios1; critérios1; ...', AVERAGEIF: 'intervalo; critérios; [intervalo_média]',
  ROUND: 'núm; núm_dígitos', ROUNDUP: 'núm; núm_dígitos', ROUNDDOWN: 'núm; núm_dígitos', TEXT: 'valor; formato_texto', CONCATENATE: 'texto1; [texto2]; ...', TEXTJOIN: 'delimitador; ignorar_vazio; texto1; ...',
  LEFT: 'texto; [núm_caract]', RIGHT: 'texto; [núm_caract]', MID: 'texto; núm_inicial; núm_caract', LEN: 'texto', SUBSTITUTE: 'texto; texto_antigo; novo_texto; [núm_da_ocorrência]',
  DATE: 'ano; mês; dia', TODAY: '', NOW: '', YEAR: 'núm_série', MONTH: 'núm_série', DAY: 'núm_série', WEEKDAY: 'núm_série; [retornar_tipo]', NETWORKDAYS: 'data_inicial; data_final; [feriados]', EDATE: 'data_inicial; meses', EOMONTH: 'data_inicial; meses',
  PMT: 'taxa; nper; vp; [vf]; [tipo]', PV: 'taxa; nper; pgto; [vf]; [tipo]', FV: 'taxa; nper; pgto; [vp]; [tipo]', NPV: 'taxa; valor1; [valor2]; ...', IRR: 'valores; [estimativa]',
  SUMPRODUCT: 'matriz1; [matriz2]; ...', MEDIAN: 'núm1; [núm2]; ...', LARGE: 'matriz; k', SMALL: 'matriz; k', RANDBETWEEN: 'inferior; superior', MOD: 'núm; divisor', POWER: 'núm; potência', SQRT: 'núm',
  CHOOSE: 'núm_índice; valor1; [valor2]; ...', UNIQUE: 'matriz; [por_col]; [exatamente_uma_vez]', FILTER: 'matriz; incluir; [se_vazia]', SORT: 'matriz; [índice_classificação]; [ordem_classificação]; [por_col]',
};

// desloca as referências relativas de linha de uma fórmula interna (inglês) em dr linhas
export function shiftRows(formula, dr) {
  if (!dr || typeof formula !== 'string' || !formula.startsWith('=')) return formula;
  // não mexe em textos entre aspas
  return formula.split(/("(?:[^"]|"")*")/).map((part, i) => (i % 2 ? part : part.replace(/(?<![A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g, (m, ca, col, ra, row) => {
    if (ra) return m;
    const n = +row + dr;
    return n < 1 ? '#REF!' : `${ca}${col}${n}`;
  }))).join('');
}

// TEXTO(valor; formato): o formato vem no padrão do Excel em português (0,00 / #.##0,00 / dd/mm/aaaa)
export function textFn(v, fmt) {
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'VERDADEIRO' : 'FALSO';
  if (v === null || v === undefined) v = 0;
  const hasAmPm = /am\/pm|a\/p/i.test(String(fmt));
  let en = '';
  const f = String(fmt);
  for (let i = 0; i < f.length; i++) {
    const ch = f[i];
    if (ch === '"') { const j = f.indexOf('"', i + 1); const end = j < 0 ? f.length : j + 1; en += f.slice(i, end); i = end - 1; continue; }
    if (ch === '[') { const j = f.indexOf(']', i); const end = j < 0 ? f.length : j + 1; en += f.slice(i, end); i = end - 1; continue; }
    if (ch === '\\') { en += f.slice(i, i + 2); i++; continue; }
    if (ch === '.') en += ',';
    else if (ch === ',') en += '.';
    else if ((ch === 'a' || ch === 'A') && !hasAmPm) en += 'y';
    else en += ch;
  }
  return numfmt.format(en, v, LOCALE);
}
