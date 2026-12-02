package com.mist.toolkit;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Serve a app a partir de https://appassets.androidplatform.net/ (origem segura,
 * com localStorage e clipboard), lendo os assets do APK e o HTML importado da
 * pasta privada da app. É o equivalente Android do protocolo mist-app://.
 */
final class AssetRouter extends WebViewClient {

  static final String HOST = "appassets.androidplatform.net";
  static final String BASE = "https://" + HOST;
  static final String SHELL = BASE + "/assets/app/index.html";

  private final Context ctx;

  AssetRouter(Context ctx) {
    this.ctx = ctx;
  }

  private static String mimeOf(String path) {
    String p = path.toLowerCase();
    if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
    if (p.endsWith(".css")) return "text/css";
    if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
    if (p.endsWith(".json")) return "application/json";
    if (p.endsWith(".svg")) return "image/svg+xml";
    if (p.endsWith(".png")) return "image/png";
    if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
    if (p.endsWith(".webp")) return "image/webp";
    if (p.endsWith(".gif")) return "image/gif";
    if (p.endsWith(".ico")) return "image/x-icon";
    if (p.endsWith(".woff2")) return "font/woff2";
    if (p.endsWith(".woff")) return "font/woff";
    if (p.endsWith(".ttf")) return "font/ttf";
    if (p.endsWith(".otf")) return "font/otf";
    if (p.endsWith(".mp3")) return "audio/mpeg";
    if (p.endsWith(".wav")) return "audio/wav";
    if (p.endsWith(".mp4")) return "video/mp4";
    if (p.endsWith(".webm")) return "video/webm";
    if (p.endsWith(".wasm")) return "application/wasm";
    if (p.endsWith(".txt") || p.endsWith(".lua") || p.endsWith(".csv")) return "text/plain";
    if (p.endsWith(".pdf")) return "application/pdf";
    return "application/octet-stream";
  }

  private static Map<String, String> headersFor(String mime) {
    Map<String, String> headers = new HashMap<>();
    headers.put("Content-Type", mime.startsWith("text/") || mime.equals("application/json") || mime.equals("image/svg+xml")
        ? mime + "; charset=utf-8"
        : mime);
    headers.put("Cache-Control", "no-store");
    headers.put("X-Content-Type-Options", "nosniff");
    return headers;
  }

  /** Injeta o shim móvel nas páginas das ferramentas (equivale ao shim do desktop). */
  private static byte[] withShim(byte[] raw) {
    String html = new String(raw, StandardCharsets.UTF_8);
    String tag = "<script src=\"" + BASE + "/assets/shim/mobile-shim.js\"></script>";
    if (html.matches("(?is).*<head[^>]*>.*")) {
      html = html.replaceFirst("(?is)(<head[^>]*>)", "$1" + tag);
    } else if (html.matches("(?is).*<html[^>]*>.*")) {
      html = html.replaceFirst("(?is)(<html[^>]*>)", "$1" + tag);
    } else {
      html = tag + html;
    }
    return html.getBytes(StandardCharsets.UTF_8);
  }

  private WebResourceResponse notFound() {
    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
        new HashMap<String, String>(), new ByteArrayInputStream("Not found".getBytes(StandardCharsets.UTF_8)));
  }

  @Override
  public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
    Uri url = request.getUrl();
    if (!HOST.equals(url.getHost())) return null;

    String path = url.getPath();
    if (path == null) return notFound();

    try {
      if (path.startsWith("/assets/")) {
        String assetPath = path.substring("/assets/".length());
        boolean isTool = assetPath.startsWith("tools/");
        InputStream in = ctx.getAssets().open(assetPath);
        byte[] data = readAll(in);
        if (isTool && assetPath.endsWith(".html")) data = withShim(data);
        return new WebResourceResponse(mimeOf(assetPath), "utf-8",
            new ByteArrayInputStream(data));
      }

      if (path.startsWith("/user/")) {
        String name = path.substring("/user/".length());
        if (name.contains("..") || name.isEmpty()) return notFound();
        File file = new File(new File(ctx.getFilesDir(), "userhtml"), name);
        if (!file.isFile()) return notFound();
        byte[] data;
        try (InputStream in = new FileInputStream(file)) {
          data = readAll(in);
        }
        if (name.toLowerCase().endsWith(".html")) data = withShim(data);
        return new WebResourceResponse(mimeOf(name), "utf-8", new ByteArrayInputStream(data));
      }
    } catch (Exception e) {
      return notFound();
    }
    return notFound();
  }

  private static byte[] readAll(InputStream in) throws Exception {
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    byte[] buf = new byte[64 * 1024];
    int read;
    while ((read = in.read(buf)) > 0) out.write(buf, 0, read);
    in.close();
    return out.toByteArray();
  }

  @Override
  public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
    Uri url = request.getUrl();
    if (HOST.equals(url.getHost())) return false;
    String scheme = url.getScheme() == null ? "" : url.getScheme();
    if ("http".equals(scheme) || "https".equals(scheme) || "mailto".equals(scheme)) {
      try {
        Intent intent = new Intent(Intent.ACTION_VIEW, url);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
      } catch (Exception ignored) {
      }
      return true;
    }
    return true;
  }
}
