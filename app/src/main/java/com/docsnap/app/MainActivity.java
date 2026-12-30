package com.docsnap.app;
import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;

public class MainActivity extends Activity {
  WebView web;
  ValueCallback<Uri[]> chooser;
  Uri shot;
  byte[] pending;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    web = new WebView(this);
    setContentView(web);
    applyStatusBar(false);

    if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
      requestPermissions(new String[]{Manifest.permission.CAMERA}, 3);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(true);
    s.setMediaPlaybackRequiresUserGesture(false);

    web.addJavascriptInterface(this, "Android");
    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onPermissionRequest(final PermissionRequest r) {
        runOnUiThread(new Runnable() {
          public void run() { r.grant(r.getResources()); }
        });
      }
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (chooser != null) chooser.onReceiveValue(null);
        chooser = cb;
        shot = null;
        Intent i;
        if (p.isCaptureEnabled()) {
          String name = "shot_" + System.currentTimeMillis() + ".jpg";
          shot = Uri.parse("content://com.docsnap.app.files/" + name);
          i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, shot);
          i.setClipData(ClipData.newRawUri("", shot));
          i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } else {
          i = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
          i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
        }
        try {
          startActivityForResult(i, 1);
        } catch (Exception e) {
          chooser = null;
          cb.onReceiveValue(null);
          say("Allow camera access in phone settings");
        }
        return true;
      }
    });
    web.loadUrl("file:///android_asset/index.html");
  }

  void applyStatusBar(boolean dark) {
    if (Build.VERSION.SDK_INT >= 21) {
      Window w = getWindow();
      w.setStatusBarColor(dark ? Color.parseColor("#0E1116") : Color.parseColor("#FFFFFF"));
      if (Build.VERSION.SDK_INT >= 23) {
        View decor = w.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (dark) flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        else flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        decor.setSystemUiVisibility(flags);
      }
    }
  }

  void say(String t) { Toast.makeText(this, t, Toast.LENGTH_SHORT).show(); }

  @JavascriptInterface public void setDarkStatusBar(final boolean dark) {
    runOnUiThread(new Runnable() {
      public void run() { applyStatusBar(dark); }
    });
  }

  @JavascriptInterface public void copy(final String text) {
    runOnUiThread(new Runnable() {
      public void run() {
        ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (cm != null) {
          cm.setPrimaryClip(ClipData.newPlainText("Docsnap", text));
          say("Copied");
        }
      }
    });
  }

  @JavascriptInterface public void save(final String name, final String mime, String data) {
    try {
      pending = Base64.decode(data, Base64.DEFAULT);
    } catch (Exception e) {
      runOnUiThread(new Runnable() { public void run() { say("Couldn't prepare file"); } });
      return;
    }
    runOnUiThread(new Runnable() {
      public void run() {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT)
          .addCategory(Intent.CATEGORY_OPENABLE)
          .setType(mime)
          .putExtra(Intent.EXTRA_TITLE, name);
        try {
          startActivityForResult(i, 2);
        } catch (ActivityNotFoundException e) {
          pending = null;
          say("No file app found");
        }
      }
    });
  }

  @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
    super.onRequestPermissionsResult(req, perms, res);
    if (req == 3 && res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) {
      web.evaluateJavascript("if(typeof resumeCamera==='function')resumeCamera()", null);
    }
  }

  @Override protected void onActivityResult(int req, int res, Intent d) {
    if (req == 1 && chooser != null) {
      Uri[] out = null;
      if (res == RESULT_OK) {
        if (shot != null) out = new Uri[]{shot};
        else if (d != null && d.getClipData() != null) {
          out = new Uri[d.getClipData().getItemCount()];
          for (int n = 0; n < out.length; n++) out[n] = d.getClipData().getItemAt(n).getUri();
        } else if (d != null && d.getData() != null) out = new Uri[]{d.getData()};
      }
      chooser.onReceiveValue(out);
      chooser = null;
    }
    if (req == 2) {
      if (res == RESULT_OK && d != null && d.getData() != null && pending != null) {
        try (OutputStream o = getContentResolver().openOutputStream(d.getData())) {
          if (o != null) { o.write(pending); say("Saved"); }
        } catch (Exception e) {
          say("Couldn't save the file");
        }
      }
      pending = null;
    }
  }

  @Override protected void onStop() {
    super.onStop();
    if (web != null) web.evaluateJavascript("if(typeof leaveCamera==='function')leaveCamera()", null);
  }

  @Override protected void onStart() {
    super.onStart();
    if (web != null) web.evaluateJavascript("if(typeof resumeCamera==='function')resumeCamera()", null);
  }

  @Override public void onBackPressed() {
    web.evaluateJavascript("typeof appBack==='function'&&appBack()", new ValueCallback<String>() {
      public void onReceiveValue(String v) { if (!"true".equals(v)) finish(); }
    });
  }
}
