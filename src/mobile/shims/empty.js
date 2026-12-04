export default {};
export const request = () => { throw new Error('rede do Node indisponível'); };
export const get = request;
export const Agent = class {};
export const execFile = () => { throw new Error('Processos externos não existem no Android.'); };
export const spawn = execFile;
export const execFileSync = execFile;
