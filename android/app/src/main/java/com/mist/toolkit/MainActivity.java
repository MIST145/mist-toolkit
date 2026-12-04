package com.mist.toolkit;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.ConsoleMessage;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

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
  private static final int REQ_WEB_FILE = 4004;

  /** altura da barra superior do shell (54dp em CSS px) */
  private static final int BAR_DP = 54;

  private static final long MAX_FILE_BYTES = 16L * 1024 * 1024;
  private static final long MAX_TOTAL_BYTES = 96L * 1024 * 1024;

  private FrameLayout root;
  private WebView web;
  private MistBridge bridge;

  /** categorias Link: WebView nativa por cima da área da ferramenta */
  private FrameLayout linkLayer;
  private WebView linkWeb;
  private boolean linkOpen;
  /** altura real da barra superior do shell, medida em CSS px pelo JS */
  private int linkTopCss;

  /** <input type=file> de uma página Link (o shim não entra em sites de terceiros) */
  private ValueCallback<Uri[]> webFileCallback;

  private String pendingReqId;
  private int pendingKind;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    root = new FrameLayout(this);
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

    linkLayer = new FrameLayout(this);
    linkLayer.setBackgroundColor(0xFF05080D);
    linkLayer.setVisibility(View.GONE);
    root.addView(linkLayer, new FrameLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

    setContentView(root);

    if (savedInstanceState != null) {
      web.restoreState(savedInstanceState);
    } else {
      web.loadUrl(AssetRouter.SHELL);
    }
  }

  @Override
  protected void onPause() {
    super.onPause();
    if (linkWeb != null) linkWeb.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (linkWeb != null) linkWeb.onResume();
  }

  @Override
  protected void onDestroy() {
    if (linkWeb != null) {
      if (linkLayer != null) linkLayer.removeAllViews();
      linkWeb.destroy();
      linkWeb = null;
      linkOpen = false;
    }
    super.onDestroy();
  }

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    if (web != null) web.saveState(outState);
  }

  @Override
  public void onBackPressed() {
    if (linkOpen && linkWeb != null) {
      if (linkWeb.canGoBack()) {
        linkWeb.goBack();
      } else {
        closeLink();
        if (web != null) web.evaluateJavascript("window.mistLinkClosed && window.mistLinkClosed()", null);
      }
      return;
    }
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

  /* ─────────────── categorias Link dentro da app ─────────────── */

  /**
   * Mostra o URL numa WebView nativa que cobre a área da ferramenta, deixando
   * a barra superior do shell acessível. É o equivalente ao <webview> do desktop.
   */
  void openLink(final String url, final String title, final int topCss) {
    if (url == null) return;
    final String target = url.trim();
    if (!target.startsWith("http://") && !target.startsWith("https://")) return;

    runOnUiThread(() -> {
      if (topCss > 0) linkTopCss = topCss;
      if (linkWeb == null) linkWeb = createLinkWeb();

      FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
      lp.topMargin = barHeightPx();

      linkLayer.removeAllViews();
      linkLayer.addView(linkWeb, lp);
      linkOpen = true;
      linkLayer.setVisibility(View.VISIBLE);

      String current = linkWeb.getUrl();
      if (current == null || !current.equals(target)) linkWeb.loadUrl(target);
    });
  }

  void closeLink() {
    runOnUiThread(() -> {
      linkOpen = false;
      if (linkLayer != null) linkLayer.setVisibility(View.GONE);
      if (linkWeb != null) {
        linkWeb.stopLoading();
        linkWeb.loadUrl("about:blank");
      }
    });
  }

  /** Esconde/mostra a página Link sem a perder (gaveta, formulários, paleta). */
  void setLinkVisible(final boolean visible) {
    runOnUiThread(() -> {
      if (linkLayer == null || !linkOpen) return;
      linkLayer.setVisibility(visible ? View.VISIBLE : View.GONE);
    });
  }

  /** Reaplica a altura da barra (rotação, teclado, barra de estado diferente). */
  void setLinkTop(final int topCss) {
    if (topCss <= 0 || topCss == linkTopCss) return;
    linkTopCss = topCss;
    runOnUiThread(() -> {
      if (linkWeb == null || linkLayer == null || !linkOpen) return;
      FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) linkWeb.getLayoutParams();
      if (lp == null) return;
      lp.topMargin = barHeightPx();
      linkWeb.setLayoutParams(lp);
    });
  }

  void reloadLink() {
    runOnUiThread(() -> {
      if (linkWeb != null && linkOpen) linkWeb.reload();
    });
  }

  private int barHeightPx() {
    int css = linkTopCss > 0 ? linkTopCss : BAR_DP;
    return (int) (css * getResources().getDisplayMetrics().density + 0.5f);
  }

  private WebView createLinkWeb() {
    WebView view = new WebView(this);
    WebSettings s = view.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setSupportMultipleWindows(false);
    s.setJavaScriptCanOpenWindowsAutomatically(false);
    s.setMediaPlaybackRequiresUserGesture(true);
    s.setUseWideViewPort(true);
    s.setLoadWithOverviewMode(true);
    s.setTextZoom(100);
    s.setCacheMode(WebSettings.LOAD_DEFAULT);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
      s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
    }

    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(view, true);

    view.setBackgroundColor(0xFF05080D);
    view.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String scheme = uri.getScheme() == null ? "" : uri.getScheme();
        if (scheme.equals("http") || scheme.equals("https")) return false;
        // mailto:, tel:, intent:// → apps do sistema
        try {
          Intent intent = new Intent(Intent.ACTION_VIEW, uri);
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          startActivity(intent);
        } catch (Exception ignored) {
        }
        return true;
      }
    });

    view.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (webFileCallback != null) webFileCallback.onReceiveValue(null);
        webFileCallback = callback;
        Intent intent;
        try {
          intent = params.createIntent();
        } catch (Exception e) {
          intent = new Intent(Intent.ACTION_GET_CONTENT);
          intent.setType("*/*");
        }
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        try {
          startActivityForResult(intent, REQ_WEB_FILE);
          return true;
        } catch (Exception e) {
          webFileCallback = null;
          return false;
        }
      }

      @Override
      public boolean onJsAlert(WebView v, String url, String message, JsResult result) {
        new android.app.AlertDialog.Builder(MainActivity.this)
            .setMessage(message)
            .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
            .setOnCancelListener(dialog -> result.cancel())
            .show();
        return true;
      }

      @Override
      public boolean onJsConfirm(WebView v, String url, String message, JsResult result) {
        new android.app.AlertDialog.Builder(MainActivity.this)
            .setMessage(message)
            .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
            .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
            .setOnCancelListener(dialog -> result.cancel())
            .show();
        return true;
      }
    });

    view.setDownloadListener((url, userAgent, contentDisposition, mime, length) ->
        downloadFromLink(url, userAgent, contentDisposition, mime));

    return view;
  }

  private void downloadFromLink(String url, String userAgent, String contentDisposition, String mime) {
    try {
      if (url == null || url.startsWith("blob:") || url.startsWith("data:")) {
        Toast.makeText(this, "Este download não é suportado dentro da app.", Toast.LENGTH_LONG).show();
        return;
      }
      String name = URLUtil.guessFileName(url, contentDisposition, mime);
      DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
      String cookie = CookieManager.getInstance().getCookie(url);
      if (cookie != null) request.addRequestHeader("Cookie", cookie);
      if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
      request.setMimeType(mime);
      request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "MIST Toolkit/" + name);
      } else {
        request.setDestinationInExternalFilesDir(this, Environment.DIRECTORY_DOWNLOADS, name);
      }
      DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
      if (manager == null) {
        Toast.makeText(this, "Não foi possível descarregar o ficheiro.", Toast.LENGTH_SHORT).show();
        return;
      }
      manager.enqueue(request);
      Toast.makeText(this, "A descarregar para Downloads/MIST Toolkit", Toast.LENGTH_SHORT).show();
    } catch (Exception e) {
      Toast.makeText(this, "Não foi possível descarregar o ficheiro.", Toast.LENGTH_SHORT).show();
    }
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

    if (requestCode == REQ_WEB_FILE) {
      ValueCallback<Uri[]> callback = webFileCallback;
      webFileCallback = null;
      if (callback != null) {
        Uri picked = (resultCode == RESULT_OK && data != null) ? data.getData() : null;
        callback.onReceiveValue(picked == null ? null : new Uri[]{picked});
      }
      return;
    }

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
