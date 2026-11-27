// pdf.js com o "worker" embutido no próprio pacote (sem arquivos externos).
import * as pdfjs from 'pdfjs-dist';
import * as worker from 'pdfjs-dist/build/pdf.worker.mjs';

globalThis.pdfjsWorker = worker;
export { pdfjs };
