// fachada: o pacote de ferramentas usa o MESMO sistema de arquivos em memória do núcleo (window.__mc.fs)
const f = window.__mc.fs;
export const { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, statSync, lstatSync, readdirSync, rmSync, unlinkSync, rmdirSync, copyFileSync, renameSync, accessSync, realpathSync, watch, watchFile, unwatchFile, constants, promises, readFile, writeFile, rm } = f;
export default f.default;
