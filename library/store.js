// Armazenamento em disco da Biblioteca: library.json com gravação atômica (tmp + fsync + rename),
// cópias de segurança rotativas e detecção de alteração externa (Drive/OneDrive/Dropbox).
'use strict';
const fs = require('fs');
const path = require('path');

const VERSION = 1;
const emptyData = () => ({ version: VERSION, rev: 0, savedAt: 0, items: [], collections: [], projects: [], searches: [], meta: {} });
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* sem espera */ } };

function atomicWrite(file, content) {
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, content); try { fs.fsyncSync(fd); } catch { /* alguns FS não suportam */ } } finally { fs.closeSync(fd); }
  let err;
  for (let i = 0; i < 8; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      err = e;
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) break;
      sleepSync(25 * (i + 1)); // antivírus/sincronizador segurando o arquivo
    }
  }
  try { fs.unlinkSync(tmp); } catch { /* ignora */ }
  throw err;
}

class Store {
  // opts: { backups: 10, backupGapMs: 60000 }
  constructor(dir, opts = {}) {
    this.dir = dir;
    this.file = path.join(dir, 'library.json');
    this.filesDir = path.join(dir, 'arquivos');
    this.backupDir = path.join(dir, 'backups');
    this.maxBackups = opts.backups == null ? 10 : opts.backups;
    this.backupGapMs = opts.backupGapMs == null ? 60000 : opts.backupGapMs;
    this.data = emptyData();
    this.sig = '';
    this.lastBackup = 0;
    this.recovered = null;
    this.load();
  }

  _sig() { try { const s = fs.statSync(this.file); return s.mtimeMs + ':' + s.size; } catch { return ''; } }
  _parse(f) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
    if (!d || typeof d !== 'object' || !Array.isArray(d.items)) throw new Error('library.json inválido');
    return { ...emptyData(), ...d };
  }
  backups() {
    try { return fs.readdirSync(this.backupDir).filter((f) => /^library-.*\.json$/.test(f)).sort().reverse().map((f) => path.join(this.backupDir, f)); } catch { return []; }
  }
  load() {
    fs.mkdirSync(this.filesDir, { recursive: true });
    this.recovered = null;
    if (!fs.existsSync(this.file)) { this.data = emptyData(); this.sig = ''; return this.data; }
    try { this.data = this._parse(this.file); } catch (e) {
      // arquivo truncado/corrompido (ex.: sincronização interrompida): tenta as cópias de segurança, da mais nova à mais antiga
      let ok = false;
      for (const b of this.backups()) { try { this.data = this._parse(b); this.recovered = { from: b, error: e.message }; ok = true; break; } catch { /* próxima */ } }
      if (ok) { try { fs.renameSync(this.file, this.file + '.corrompido-' + Date.now()); } catch { /* ignora */ } try { atomicWrite(this.file, JSON.stringify(this.data)); } catch { /* ignora */ } }
      if (!ok) {
        try { fs.renameSync(this.file, this.file + '.corrompido-' + Date.now()); } catch { /* ignora */ }
        this.data = emptyData();
        this.recovered = { from: null, error: e.message };
      }
    }
    this.sig = this._sig();
    return this.data;
  }
  // true se o arquivo mudou no disco desde a última leitura/gravação (recarrega)
  refreshIfChanged() {
    const s = this._sig();
    if (s === this.sig) return false;
    this.load();
    return true;
  }
  _backup() {
    if (!this.maxBackups || !fs.existsSync(this.file)) return;
    const now = Date.now();
    if (now - this.lastBackup < this.backupGapMs && this.backups().length) return;
    fs.mkdirSync(this.backupDir, { recursive: true });
    const stamp = new Date(now).toISOString().replace(/[-:T]/g, '').replace(/\..+/, '') + '-' + String(now % 1000).padStart(3, '0');
    try { fs.copyFileSync(this.file, path.join(this.backupDir, `library-${stamp}.json`)); this.lastBackup = now; } catch { return; }
    for (const old of this.backups().slice(this.maxBackups)) { try { fs.unlinkSync(old); } catch { /* ignora */ } }
  }
  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.data.rev = (this.data.rev || 0) + 1;
    this.data.savedAt = Date.now();
    this._backup();
    atomicWrite(this.file, JSON.stringify(this.data));
    this.sig = this._sig();
  }
}

module.exports = { Store, atomicWrite, emptyData };
