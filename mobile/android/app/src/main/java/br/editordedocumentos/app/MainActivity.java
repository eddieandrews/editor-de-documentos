package br.editordedocumentos.app;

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
