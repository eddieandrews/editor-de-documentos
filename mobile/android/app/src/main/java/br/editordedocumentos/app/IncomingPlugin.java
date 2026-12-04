package br.editordedocumentos.app;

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
    return name.replaceAll("[\\\\/:*?\"<>|]+", "_");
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
