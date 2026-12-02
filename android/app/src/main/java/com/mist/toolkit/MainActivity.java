package com.mist.toolkit;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * MIST // Toolkit para Android.
 *
 * O shell e as ferramentas são exactamente os do desktop; o que muda é a
 * plataforma: em vez de Electron + mist-app://, um WebView com origem
 * https://appassets.androidplatform.net e um bridge nativo para ficheiros.
 */
public class MainActivity extends Activity {

  private static final int REQ_FILES = 4001;
  private static final int REQ_FOLDER = 4002;
  private static final int REQ_HTML = 4003;

  private static final long MAX_FILE_BYTES = 16L * 1024 * 1024;
  private static final long MAX_TOTAL_BYTES = 96L * 1024 * 1024;

  private WebView web;
  private MistBridge bridge;

  private String pendingReqId;
  private int pendingKind;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    FrameLayout root = new FrameLayout(this);
    root.setBackgroundColor(0xFF05080D);

    web = new WebView(this);
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(true);
    settings.setSupportMultipleWindows(false);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setMediaPlaybackRequiresUserGesture(true);
    settings.setUseWideViewPort(true);
    settings.setLoadWithOverviewMode(false);
    settings.setTextZoom(100);
    settings.setCacheMode(WebSettings.LOAD_DEFAULT);

    web.setBackgroundColor(0xFF05080D);
    web.setWebViewClient(new AssetRouter(this));
    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onConsoleMessage(ConsoleMessage message) {
        android.util.Log.d("MISTWeb", message.message() + " @" + message.lineNumber());
        return true;
      }

      @Override
      public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
        new android.app.AlertDialog.Builder(MainActivity.this)
            .setMessage(message)
            .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
            .setOnCancelListener(dialog -> result.cancel())
            .show();
        return true;
      }

      @Override
      public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
        new android.app.AlertDialog.Builder(MainActivity.this)
            .setMessage(message)
            .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
            .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
            .setOnCancelListener(dialog -> result.cancel())
            .show();
        return true;
      }
    });

    bridge = new MistBridge(this);
    web.addJavascriptInterface(bridge, "MistNative");

    root.addView(web, new FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    setContentView(root);

    if (savedInstanceState != null) {
      web.restoreState(savedInstanceState);
    } else {
      web.loadUrl(AssetRouter.SHELL);
    }
  }

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    if (web != null) web.saveState(outState);
  }

  @Override
  public void onBackPressed() {
    if (web == null) {
      super.onBackPressed();
      return;
    }
    web.evaluateJavascript("(window.mistBack && window.mistBack()) ? '1' : '0'", value -> {
      if (!"\"1\"".equals(value)) {
        MainActivity.super.onBackPressed();
      }
    });
  }

  /* ─────────────── pickers ─────────────── */

  void startFilePick(String reqId, boolean multiple, String mime) {
    pendingReqId = reqId;
    pendingKind = REQ_FILES;
    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
    intent.addCategory(Intent.CATEGORY_OPENABLE);
    String[] types = splitMimes(mime);
    intent.setType(types.length == 1 ? types[0] : "*/*");
    if (types.length > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
    if (multiple) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    try {
      startActivityForResult(intent, REQ_FILES);
    } catch (Exception e) {
      resolve(pendingReqId, error("Não foi possível abrir o seletor de ficheiros."));
    }
  }

  void startFolderPick(String reqId, boolean write) {
    pendingReqId = reqId;
    pendingKind = REQ_FOLDER;
    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
        | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
    try {
      startActivityForResult(intent, REQ_FOLDER);
    } catch (Exception e) {
      resolve(pendingReqId, error("Não foi possível abrir o seletor de pastas."));
    }
  }

  void startHtmlPick(String reqId) {
    pendingReqId = reqId;
    pendingKind = REQ_HTML;
    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
    intent.addCategory(Intent.CATEGORY_OPENABLE);
    intent.setType("*/*");
    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"text/html", "text/plain"});
    try {
      startActivityForResult(intent, REQ_HTML);
    } catch (Exception e) {
      resolve(pendingReqId, error("Não foi possível abrir o seletor de ficheiros."));
    }
  }

  private static String[] splitMimes(String mime) {
    if (mime == null || mime.trim().isEmpty()) return new String[]{"*/*"};
    String[] parts = mime.split(",");
    String[] out = new String[parts.length];
    for (int i = 0; i < parts.length; i++) out[i] = parts[i].trim();
    return out;
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    String reqId = pendingReqId;
    pendingReqId = null;
    if (reqId == null) return;

    if (resultCode != RESULT_OK || data == null) {
      resolve(reqId, canceled());
      return;
    }

    try {
      if (requestCode == REQ_FILES) {
        resolve(reqId, filesResult(data));
      } else if (requestCode == REQ_FOLDER) {
        Uri tree = data.getData();
        if (tree == null) {
          resolve(reqId, canceled());
          return;
        }
        try {
          getContentResolver().takePersistableUriPermission(tree,
              Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception ignored) {
        }
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("token", tree.toString());
        out.put("name", folderName(tree));
        resolve(reqId, out.toString());
      } else if (requestCode == REQ_HTML) {
        resolve(reqId, htmlResult(data.getData()));
      } else {
        resolve(reqId, canceled());
      }
    } catch (Exception e) {
      resolve(reqId, error(e.getMessage() == null ? "Falha ao ler o ficheiro." : e.getMessage()));
    }
  }

  private static String folderName(Uri tree) {
    try {
      String docId = DocumentsContract.getTreeDocumentId(tree);
      int colon = docId.indexOf(':');
      String tail = colon >= 0 ? docId.substring(colon + 1) : docId;
      int slash = tail.lastIndexOf('/');
      String name = slash >= 0 ? tail.substring(slash + 1) : tail;
      return name.isEmpty() ? "pasta" : name;
    } catch (Exception e) {
      return "pasta";
    }
  }

  private String[] nameAndSize(Uri uri) {
    String name = null;
    long size = -1;
    try (Cursor cursor = getContentResolver().query(uri,
        new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
      if (cursor != null && cursor.moveToFirst()) {
        name = cursor.getString(0);
        if (!cursor.isNull(1)) size = cursor.getLong(1);
      }
    } catch (Exception ignored) {
    }
    if (name == null) {
      String path = uri.getLastPathSegment();
      name = path == null ? "ficheiro" : path;
    }
    return new String[]{name, String.valueOf(size)};
  }

  private String filesResult(Intent data) throws Exception {
    JSONArray files = new JSONArray();
    long total = 0;

    java.util.List<Uri> uris = new java.util.ArrayList<>();
    if (data.getClipData() != null) {
      for (int i = 0; i < data.getClipData().getItemCount(); i++) {
        uris.add(data.getClipData().getItemAt(i).getUri());
      }
    } else if (data.getData() != null) {
      uris.add(data.getData());
    }

    for (Uri uri : uris) {
      String[] meta = nameAndSize(uri);
      String name = meta[0];
      long size = Long.parseLong(meta[1]);
      JSONObject item = new JSONObject();
      item.put("name", name);
      item.put("size", size);
      item.put("rel", name);
      if (size > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) {
        item.put("b64", "");
        item.put("skipped", true);
      } else {
        byte[] bytes = Saf.readBytes(this, uri);
        total += bytes.length;
        item.put("b64", Base64.encodeToString(bytes, Base64.NO_WRAP));
      }
      files.put(item);
    }

    JSONObject out = new JSONObject();
    out.put("ok", true);
    out.put("files", files);
    return out.toString();
  }

  private String htmlResult(Uri uri) throws Exception {
    if (uri == null) return canceled();
    String[] meta = nameAndSize(uri);
    String name = meta[0];
    byte[] bytes = Saf.readBytes(this, uri);
    String content = new String(bytes, StandardCharsets.UTF_8);
    String safe = MistBridge.sanitizeHtmlName(name);

    File dir = new File(getFilesDir(), "userhtml");
    if (!dir.isDirectory()) dir.mkdirs();
    File target = new File(dir, safe);
    int index = 1;
    while (target.exists()) {
      String base = safe;
      String ext = "";
      int dot = safe.lastIndexOf('.');
      if (dot > 0) {
        base = safe.substring(0, dot);
        ext = safe.substring(dot);
      }
      target = new File(dir, base + "-" + (index++) + ext);
    }
    try (FileOutputStream out = new FileOutputStream(target)) {
      out.write(bytes);
    }

    JSONObject result = new JSONObject();
    result.put("ok", true);
    result.put("name", name);
    result.put("value", "html/" + target.getName());
    result.put("copied", !target.getName().equals(name));
    result.put("size", bytes.length);
    return result.toString();
  }

  /* ─────────────── ponte de resultados para o JS ─────────────── */

  void resolve(String reqId, String json) {
    if (reqId == null || web == null) return;
    final String script = "window.__mistResolve(" + JSONObject.quote(reqId) + "," + json + ");";
    runOnUiThread(() -> web.evaluateJavascript(script, null));
  }

  private static String canceled() {
    return "{\"ok\":false,\"canceled\":true}";
  }

  private static String error(String message) {
    try {
      JSONObject out = new JSONObject();
      out.put("ok", false);
      out.put("error", message == null ? "Erro inesperado." : message);
      return out.toString();
    } catch (Exception e) {
      return "{\"ok\":false,\"error\":\"Erro inesperado.\"}";
    }
  }
}
