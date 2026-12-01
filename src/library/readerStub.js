// Substituto do leitor (src/library/reader/index.js) enquanto ele não existir: abre o arquivo no programa padrão do sistema.
export async function openReader(itemId, fileId) {
  await window.api.library.openFile({ id: itemId, fileId });
}
