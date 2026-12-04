// Despachante dos testes de navegação (modos nav-*): SMOKE_MODE=nav-word carrega scripts/nav-word.js, etc.
// Cada arquivo exporta (win) => ... e usa scripts/nav-audit-core.js.
module.exports = (win) => {
  const m = String(process.env.SMOKE_MODE || '').replace(/^nav-/, '');
  return require(`./scripts/nav-${m}.js`)(win);
};
