// GitHub CLI de mentira para os testes (GH_CMD): sem rede e sem contas reais.
const a = process.argv.slice(2);
const j = a.join(' ');
if (a[0] === '--version') console.log('gh version 0.0.0 (mock)');
else if (a[0] === 'auth' && a[1] === 'status') console.log('github.com\n  ✓ Logged in to github.com account mockuser (keyring)\n  - Active account: true');
else if (a[0] === 'auth' && a[1] === 'token') console.log('ghp_mock');
else if (a[0] === 'api' && a[1] === 'user') console.log(JSON.stringify({ login: 'mockuser', name: 'Mock User', id: 1 }));
else if (a[0] === 'api') {
  for (const n of ['mockuser/tese', 'mockuser/artigo-latex', 'org/relatorio']) console.log(JSON.stringify({ nameWithOwner: n, description: `Repo ${n}`, isPrivate: n.endsWith('tese'), updatedAt: '2030-01-01T00:00:00Z', url: `https://github.com/${n}` }));
} else if (/^repo create/.test(j)) console.log('https://github.com/mockuser/' + a[2]);
else if (a[0] === 'auth' && a[1] === 'git-credential') process.exit(0);
else { console.error('fake-gh: comando nao suportado: ' + j); process.exit(1); }
