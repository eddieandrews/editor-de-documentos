// Ajusta o projeto Android gerado por "npx cap add android" (idempotente): minSdk 26, permissões, intent-filters
// ("Abrir com"/Compartilhar para .docx .xlsx .csv .pptx .tex .bib .pdf .quadro .ris), plugins nativos (Incoming/Print),
// e ícone adaptativo a partir de build/icon.png (sharp). Uso: node scripts/mobile-android-setup.js
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { FILE_TYPES } = require('../integration/types');

const root = path.join(__dirname, '..');
const android = path.join(root, 'mobile/android');
const main = path.join(android, 'app/src/main');
const res = path.join(main, 'res');
if (!fs.existsSync(android)) { console.error('Rode antes: cd mobile && npx cap add android'); process.exit(1); }

// ---------- SDK ----------
const vg = path.join(android, 'variables.gradle');
fs.writeFileSync(vg, fs.readFileSync(vg, 'utf8').replace(/minSdkVersion = \d+/, 'minSdkVersion = 26').replace(/targetSdkVersion = \d+/, 'targetSdkVersion = 35').replace(/compileSdkVersion = \d+/, 'compileSdkVersion = 35'));

// ---------- manifesto ----------
const exts = FILE_TYPES.map((t) => t.ext);
const mimes = [...new Set(FILE_TYPES.flatMap((t) => [t.mime, ...(t.aliases || [])]))];
const generic = ['application/octet-stream', 'text/plain', 'application/zip', 'application/x-zip-compressed', '*/*'];
const pat = (e) => [`.*\\\\.${e}`, `.*\\\\..*\\\\.${e}`, `.*\\\\..*\\\\..*\\\\.${e}`, `.*\\\\..*\\\\..*\\\\..*\\\\.${e}`];
const dataMime = (list) => list.map((m) => `                <data android:mimeType="${m}" />`).join('\n');
const filters = `
            <!-- Abrir com / Compartilhar: gerado por scripts/mobile-android-setup.js -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
${dataMime(mimes)}
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="content" />
                <data android:scheme="file" />
                <data android:host="*" />
${generic.map((m) => `                <data android:mimeType="${m}" />`).join('\n')}
${exts.flatMap(pat).map((p) => `                <data android:pathPattern="${p}" />`).join('\n')}
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
${dataMime([...mimes, 'application/octet-stream'])}
            </intent-filter>
`;
const mf = path.join(main, 'AndroidManifest.xml');
let x = fs.readFileSync(mf, 'utf8');
x = x.replace(/\n\s*<!-- Abrir com[\s\S]*?<\/intent-filter>\n(?=\s*<\/intent-filter>|\s*<\/activity>)/, '\n');
if (!x.includes('Abrir com / Compartilhar')) x = x.replace(/(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/, `$1\n${filters}`);
if (!x.includes('WRITE_EXTERNAL_STORAGE')) x = x.replace('</manifest>', '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />\n    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />\n</manifest>');
fs.writeFileSync(mf, x);

// ---------- Java: MainActivity + plugins ----------
const pkgDir = path.join(main, 'java/br/editordedocumentos/app');
fs.writeFileSync(path.join(pkgDir, 'MainActivity.java'), `package br.editordedocumentos.app;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(IncomingPlugin.class);
    registerPlugin(PrintPlugin.class);
    super.onCreate(savedInstanceState);
    IncomingPlugin.handle(this, getIntent());
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    IncomingPlugin.handle(this, intent);
  }
}
`);
fs.writeFileSync(path.join(pkgDir, 'PrintPlugin.java'), `package br.editordedocumentos.app;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Imprimir / "Salvar como PDF" com o diálogo nativo do Android (a WebView do Capacitor não implementa window.print()).
@CapacitorPlugin(name = "Print")
public class PrintPlugin extends Plugin {
  @PluginMethod
  public void print(PluginCall call) {
    final String title = call.getString("title", "Documento");
    getActivity().runOnUiThread(() -> {
      try {
        PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
        WebView wv = getBridge().getWebView();
        PrintDocumentAdapter adapter = wv.createPrintDocumentAdapter(title);
        pm.print(title, adapter, new PrintAttributes.Builder().build());
        call.resolve();
      } catch (Exception e) {
        call.reject(String.valueOf(e.getMessage()));
      }
    });
  }
}
`);
fs.writeFileSync(path.join(pkgDir, 'IncomingPlugin.java'), `package br.editordedocumentos.app;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

// Arquivos recebidos de outros apps (VIEW/SEND): copiados para cache/incoming e entregues ao JavaScript (getPending + evento "incoming").
@CapacitorPlugin(name = "Incoming")
public class IncomingPlugin extends Plugin {
  private static final List<String[]> pending = new ArrayList<>();
  private static IncomingPlugin instance;

  @Override
  public void load() { instance = this; }

  static synchronized void handle(Context ctx, Intent intent) {
    if (intent == null) return;
    String a = intent.getAction();
    List<Uri> uris = new ArrayList<>();
    if (Intent.ACTION_VIEW.equals(a) && intent.getData() != null) uris.add(intent.getData());
    else if (Intent.ACTION_SEND.equals(a)) {
      Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
      if (u != null) uris.add(u);
    } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
      ArrayList<Uri> l = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
      if (l != null) uris.addAll(l);
    }
    boolean any = false;
    for (Uri u : uris) {
      try {
        String name = displayName(ctx, u);
        File dir = new File(ctx.getCacheDir(), "incoming");
        dir.mkdirs();
        File out = new File(dir, name);
        try (InputStream in = ctx.getContentResolver().openInputStream(u); FileOutputStream os = new FileOutputStream(out)) {
          byte[] buf = new byte[65536]; int n;
          while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        }
        pending.add(new String[] { name, "incoming/" + name });
        any = true;
      } catch (Exception e) { /* arquivo ilegível: ignora */ }
    }
    intent.setAction(Intent.ACTION_MAIN); // não reprocessa ao recriar
    if (any && instance != null) instance.notifyListeners("incoming", new JSObject());
  }

  private static String displayName(Context ctx, Uri u) {
    String name = null;
    if ("content".equals(u.getScheme())) {
      try (Cursor c = ctx.getContentResolver().query(u, null, null, null, null)) {
        if (c != null && c.moveToFirst()) { int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (i >= 0) name = c.getString(i); }
      } catch (Exception e) { /* usa o fim do caminho */ }
    }
    if (name == null || name.isEmpty()) name = u.getLastPathSegment();
    if (name == null || name.isEmpty()) name = "arquivo";
    return name.replaceAll("[\\\\\\\\/:*?\\"<>|]+", "_");
  }

  @PluginMethod
  public void getPending(PluginCall call) {
    JSArray arr = new JSArray();
    synchronized (IncomingPlugin.class) {
      for (String[] p : pending) { JSObject o = new JSObject(); o.put("name", p[0]); o.put("path", p[1]); arr.put(o); }
      pending.clear();
    }
    JSObject r = new JSObject();
    r.put("files", arr);
    call.resolve(r);
  }
}
`);

// ---------- ícone adaptativo ----------
(async () => {
  const src = path.join(root, 'build/icon.png');
  const bg = '#0E6B73';
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  const rounded = (s) => Buffer.from(`<svg width="${s}" height="${s}"><rect width="${s}" height="${s}" rx="${s / 2}" fill="#fff"/></svg>`);
  const square = (s) => Buffer.from(`<svg width="${s}" height="${s}"><rect width="${s}" height="${s}" rx="${Math.round(s * 0.18)}" fill="#fff"/></svg>`);
  for (const [d, k] of Object.entries(dens)) {
    const dir = path.join(res, `mipmap-${d}`);
    fs.mkdirSync(dir, { recursive: true });
    const L = Math.round(48 * k); // ícone legado 48dp
    const F = Math.round(108 * k); // camada do ícone adaptativo 108dp (a parte segura é 66dp)
    const art = await sharp(src).resize(L, L, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    await sharp(art).composite([{ input: square(L), blend: 'dest-in' }]).png().toFile(path.join(dir, 'ic_launcher.png'));
    await sharp(art).composite([{ input: rounded(L), blend: 'dest-in' }]).png().toFile(path.join(dir, 'ic_launcher_round.png'));
    const inner = Math.round(F * 0.6);
    await sharp({ create: { width: F, height: F, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: await sharp(src).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(), gravity: 'center' }])
      .png().toFile(path.join(dir, 'ic_launcher_foreground.png'));
  }
  fs.writeFileSync(path.join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${bg}</color>\n</resources>\n`);
  const any = path.join(res, 'mipmap-anydpi-v26');
  fs.mkdirSync(any, { recursive: true });
  const ad = (tag) => `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/ic_launcher_background"/>\n    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n</adaptive-icon>\n`;
  fs.writeFileSync(path.join(any, 'ic_launcher.xml'), ad());
  fs.writeFileSync(path.join(any, 'ic_launcher_round.xml'), ad());
  for (const f of ['drawable/ic_launcher_background.xml', 'drawable-v24/ic_launcher_foreground.xml']) fs.rmSync(path.join(res, f), { force: true });
  console.log('android: SDK 26/35, manifesto, plugins nativos e ícone prontos');
})().catch((e) => { console.error(e); process.exit(1); });
