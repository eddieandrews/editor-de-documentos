// library/pdfmeta.js no celular: mesma extração (pdf-lib + pdf.js), com o worker do pdf.js servido pelo app (pdfjs/pdf.worker.min.mjs).
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import real from '../../../library/pdfmeta.js';

try { pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', document.baseURI).href; } catch { /* sem DOM (testes): o pdfmeta usa o texto de reserva */ }
export const { extractPdfIdentifiers, fallbackText, pdfInfo, extractText } = real;
export default real;
