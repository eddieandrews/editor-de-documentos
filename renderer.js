const page = document.getElementById('page');
const docname = document.getElementById('docname');
const status = document.getElementById('status');
let fileName = 'Documento1.docx';

const exec = (cmd, val = null) => {
  page.focus();
  document.execCommand(cmd, false, val);
  update();
};

function update() {
  const words = page.innerText.trim().split(/\s+/).filter(Boolean).length;
  document.getElementById('count').textContent = `${words} palavras`;
}

function flash(msg) {
  status.textContent = `— ${msg}`;
  setTimeout(() => (status.textContent = ''), 2500);
}

document.querySelectorAll('[data-cmd]').forEach((b) =>
  b.addEventListener('mousedown', (e) => {
    e.preventDefault();
    exec(b.dataset.cmd);
  })
);

document.getElementById('block').onchange = (e) => exec('formatBlock', e.target.value);
document.getElementById('font').onchange = (e) => exec('fontName', e.target.value);
document.getElementById('size').onchange = (e) => exec('fontSize', e.target.value);
document.getElementById('color').oninput = (e) => exec('foreColor', e.target.value);

document.getElementById('table').onclick = () => {
  const row = '<tr>' + '<td><br></td>'.repeat(3) + '</tr>';
  exec('insertHTML', `<table><tbody>${row.repeat(3)}</tbody></table><p><br></p>`);
};

async function openDoc() {
  const r = await window.api.openDocx();
  if (!r) return;
  page.innerHTML = r.html || '<p><br></p>';
  fileName = r.name;
  docname.textContent = fileName;
  update();
  flash('aberto');
}

async function saveDoc() {
  const saved = await window.api.saveDocx(page.innerHTML, fileName);
  if (!saved) return;
  fileName = saved;
  docname.textContent = fileName;
  flash('salvo');
}

document.getElementById('open').onclick = openDoc;
document.getElementById('save').onclick = saveDoc;
page.addEventListener('input', update);
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey) return;
  if (e.key === 's') { e.preventDefault(); saveDoc(); }
  if (e.key === 'o') { e.preventDefault(); openDoc(); }
});
update();
