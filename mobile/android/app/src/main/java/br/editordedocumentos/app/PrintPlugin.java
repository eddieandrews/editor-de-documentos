package br.editordedocumentos.app;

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
