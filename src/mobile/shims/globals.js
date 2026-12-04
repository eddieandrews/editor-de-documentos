// injetado em todo o pacote: Buffer e process do Node para os módulos do processo principal que rodam na WebView
import { Buffer } from 'buffer';
export { Buffer };
export const process = globalThis.process && globalThis.process.versions ? globalThis.process : { env: {}, platform: 'android', versions: {}, cwd: () => '/', nextTick: (f, ...a) => queueMicrotask(() => f(...a)), argv: [], browser: true, emitWarning() {}, on() {}, off() {} };
if (typeof globalThis.Buffer === 'undefined') globalThis.Buffer = Buffer;
if (!globalThis.process) globalThis.process = process;
