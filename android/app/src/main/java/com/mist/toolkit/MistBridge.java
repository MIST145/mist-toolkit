package com.mist.toolkit;

import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.List;

/**
 * Ponte JS ↔ Android. Equivale ao preload do desktop: o renderer só vê estes
 * métodos, nunca o sistema de ficheiros.
 */
final class MistBridge {

  private final MainActivity activity;
  private final Context ctx;

  MistBridge(MainActivity activity) {
    this.activity = activity;
    this.ctx = activity.getApplicationContext();
  }

  /* ─────────────── estado (categories.json) ─────────────── */

  private File stateFile() {
    return new File(ctx.getFilesDir(), "categories.json");
  }

  @JavascriptInterface
  public String loadState() {
    try {
      File file = stateFile();
      if (!file.isFile()) return "";
      byte[] data = Files.readAllBytes(file.toPath());
      return new String(data, StandardCharsets.UTF_8);
    } catch (Exception e) {
      return "";
    }
  }

  @JavascriptInterface
  public boolean saveState(String json) {
    try {
      File file = stateFile();
      File tmp = new File(ctx.getFilesDir(), "categories.json.tmp");
      try (FileOutputStream out = new FileOutputStream(tmp)) {
        out.write(json.getBytes(StandardCharsets.UTF_8));
        out.flush();
        out.getFD().sync();
      }
      if (file.isFile()) {
        try {
          Files.copy(file.toPath(), new File(ctx.getFilesDir(), "categories.json.bak").toPath(),
              StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception ignored) {
        }
      }
      return tmp.renameTo(file) || (file.delete() && tmp.renameTo(file));
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public String loadBackup() {
    try {
      File bak = new File(ctx.getFilesDir(), "categories.json.bak");
      if (!bak.isFile()) return "";
      return new String(Files.readAllBytes(bak.toPath()), StandardCharsets.UTF_8);
    } catch (Exception e) {
      return "";
    }
  }

  /* ─────────────── ferramentas incluídas (assets/tools) ─────────────── */

  @JavascriptInterface
  public String seedTools() {
    JSONArray out = new JSONArray();
    try {
      String[] names = ctx.getAssets().list("tools");
      if (names != null) {
        for (String name : names) {
          if (name.toLowerCase().endsWith(".html")) out.put(name);
        }
      }
    } catch (Exception ignored) {
    }
    return out.toString();
  }

  @JavascriptInterface
  public String seedCategories() {
    try {
      java.io.InputStream in = ctx.getAssets().open("seed/categories.json");
      java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
      byte[] chunk = new byte[8192];
      int read;
      while ((read = in.read(chunk)) > 0) buf.write(chunk, 0, read);
      in.close();
      return new String(buf.toByteArray(), StandardCharsets.UTF_8);
    } catch (Exception e) {
      return "";
    }
  }

  /* ─────────────── HTML importado pelo utilizador ─────────────── */

  private File userDir() {
    File dir = new File(ctx.getFilesDir(), "userhtml");
    if (!dir.isDirectory()) dir.mkdirs();
    return dir;
  }

  @JavascriptInterface
  public boolean writeUserHtml(String name, String content) {
    try {
      String safe = sanitizeHtmlName(name);
      File file = new File(userDir(), safe);
      try (FileOutputStream out = new FileOutputStream(file)) {
        out.write(content.getBytes(StandardCharsets.UTF_8));
      }
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public boolean deleteUserHtml(String name) {
    try {
      String safe = sanitizeHtmlName(name);
      File file = new File(userDir(), safe);
      return !file.exists() || file.delete();
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public boolean hasUserHtml(String name) {
    try {
      return new File(userDir(), sanitizeHtmlName(name)).isFile();
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public String readUserHtml(String name) {
    try {
      File file = new File(userDir(), sanitizeHtmlName(name));
      if (!file.isFile()) return "";
      return new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
    } catch (Exception e) {
      return "";
    }
  }

  static String sanitizeHtmlName(String name) {
    String base = name == null ? "" : name.replace('\\', '/');
    int slash = base.lastIndexOf('/');
    if (slash >= 0) base = base.substring(slash + 1);
    base = base.replaceAll("[^A-Za-z0-9._-]", "-");
    if (base.isEmpty()) base = "categoria.html";
    if (!base.toLowerCase().endsWith(".html") && !base.toLowerCase().endsWith(".htm")) base += ".html";
    return base;
  }

  /* ─────────────── pastas SAF (tokens) ─────────────── */

  @JavascriptInterface
  public String listFolder(String token) {
    JSONArray out = new JSONArray();
    try {
      Uri treeUri = Uri.parse(token);
      List<Saf.Entry> entries = Saf.list(ctx, treeUri);
      for (Saf.Entry entry : entries) {
        JSONObject item = new JSONObject();
        item.put("name", entry.name);
        item.put("rel", entry.rel);
        item.put("size", entry.size);
        item.put("mime", entry.mime);
        out.put(item);
      }
    } catch (Exception ignored) {
    }
    return out.toString();
  }

  @JavascriptInterface
  public String readFile(String token, String rel) {
    try {
      return Saf.readBase64(ctx, Uri.parse(token), rel);
    } catch (Exception e) {
      return "";
    }
  }

  @JavascriptInterface
  public String writeFile(String token, String rel, String b64) {
    try {
      return Saf.writeBase64(ctx, Uri.parse(token), rel, b64);
    } catch (Exception e) {
      return "err:" + e.getMessage();
    }
  }

  @JavascriptInterface
  public String deleteFile(String token, String rel) {
    try {
      return Saf.delete(ctx, Uri.parse(token), rel);
    } catch (Exception e) {
      return "err:" + e.getMessage();
    }
  }

  /* ─────────────── downloads → pasta Downloads do telemóvel ─────────────── */

  @JavascriptInterface
  public String saveDownload(String name, String b64) {
    try {
      String safe = (name == null || name.trim().isEmpty()) ? "download.txt" : name.trim();
      safe = safe.replace('/', '-').replace('\\', '-');
      byte[] bytes = Base64.decode(b64 == null ? "" : b64, Base64.DEFAULT);

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mimeFor(safe));
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MIST Toolkit");
        Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) return "err:sem acesso a Downloads";
        try (OutputStream out = ctx.getContentResolver().openOutputStream(uri, "wt")) {
          if (out == null) return "err:sem escrita";
          out.write(bytes);
          out.flush();
        }
        return "ok:" + safe;
      }

      File dir = new File(Environment.getExternalStoragePublicDirectory(
          Environment.DIRECTORY_DOWNLOADS), "MIST Toolkit");
      if (!dir.isDirectory() && !dir.mkdirs()) return "err:sem pasta";
      File target = new File(dir, safe);
      int index = 1;
      String base = safe;
      String ext = "";
      int dot = safe.lastIndexOf('.');
      if (dot > 0) {
        base = safe.substring(0, dot);
        ext = safe.substring(dot);
      }
      while (target.exists()) target = new File(dir, base + " (" + (index++) + ")" + ext);
      try (FileOutputStream out = new FileOutputStream(target)) {
        out.write(bytes);
        out.flush();
      }
      return "ok:" + target.getName();
    } catch (Exception e) {
      return "err:" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
    }
  }

  private static String mimeFor(String name) {
    String lower = name.toLowerCase();
    if (lower.endsWith(".json")) return "application/json";
    if (lower.endsWith(".lua") || lower.endsWith(".txt")) return "text/plain";
    if (lower.endsWith(".html")) return "text/html";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    return "application/octet-stream";
  }

  /* ─────────────── pickers assíncronos ─────────────── */

  @JavascriptInterface
  public void pickFiles(String reqId, boolean multiple, String mime) {
    activity.startFilePick(reqId, multiple, mime);
  }

  @JavascriptInterface
  public void pickFolder(String reqId, boolean write) {
    activity.startFolderPick(reqId, write);
  }

  @JavascriptInterface
  public void pickHtml(String reqId) {
    activity.startHtmlPick(reqId);
  }

  /* ─────────────── vários ─────────────── */

  @JavascriptInterface
  public String appVersion() {
    try {
      return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName;
    } catch (Exception e) {
      return "";
    }
  }

  @JavascriptInterface
  public boolean openExternal(String url) {
    try {
      Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      ctx.startActivity(intent);
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  /* ─────────────── categorias Link dentro da app ─────────────── */

  @JavascriptInterface
  public boolean openLink(String url, String title, int topCss) {
    try {
      activity.openLink(url, title, topCss);
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  @JavascriptInterface
  public void setLinkTop(int topCss) {
    activity.setLinkTop(topCss);
  }

  @JavascriptInterface
  public void closeLink() {
    activity.closeLink();
  }

  @JavascriptInterface
  public void linkVisible(boolean visible) {
    activity.setLinkVisible(visible);
  }

  @JavascriptInterface
  public void reloadLink() {
    activity.reloadLink();
  }

  @JavascriptInterface
  public void toast(String message) {
    final String text = message == null ? "" : message;
    activity.runOnUiThread(() ->
        Toast.makeText(activity, text, Toast.LENGTH_SHORT).show());
  }
}
