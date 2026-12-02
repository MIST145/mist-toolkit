package com.mist.toolkit;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Acesso à Storage Access Framework: ler/escrever/apagar dentro de uma pasta
 * escolhida pelo utilizador (equivalente ao showDirectoryPicker do desktop).
 */
final class Saf {

  static final int MAX_FILES = 6000;
  static final int MAX_DEPTH = 12;
  static final long MAX_READ_BYTES = 48L * 1024 * 1024;

  static final class Entry {
    final String rel;
    final String name;
    final long size;
    final String mime;

    Entry(String rel, String name, long size, String mime) {
      this.rel = rel;
      this.name = name;
      this.size = size;
      this.mime = mime;
    }
  }

  private Saf() {}

  private static Uri childUri(Uri treeUri, String docId) {
    return DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId);
  }

  private static Uri docUri(Uri treeUri, String docId) {
    return DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
  }

  private static final String[] PROJ = {
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE,
      DocumentsContract.Document.COLUMN_SIZE
  };

  /** Lista recursiva de ficheiros dentro da árvore. */
  static List<Entry> list(Context ctx, Uri treeUri) {
    List<Entry> out = new ArrayList<>();
    try {
      String rootId = DocumentsContract.getTreeDocumentId(treeUri);
      walk(ctx, treeUri, rootId, "", out, 0);
    } catch (Exception ignored) {
    }
    return out;
  }

  private static void walk(Context ctx, Uri treeUri, String docId, String prefix,
                           List<Entry> out, int depth) {
    if (depth > MAX_DEPTH || out.size() >= MAX_FILES) return;
    ContentResolver cr = ctx.getContentResolver();
    try (Cursor c = cr.query(childUri(treeUri, docId), PROJ, null, null, null)) {
      if (c == null) return;
      while (c.moveToNext() && out.size() < MAX_FILES) {
        String id = c.getString(0);
        String name = c.getString(1);
        String mime = c.getString(2);
        long size = c.isNull(3) ? 0L : c.getLong(3);
        if (name == null) continue;
        String rel = prefix.isEmpty() ? name : prefix + "/" + name;
        if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
          walk(ctx, treeUri, id, rel, out, depth + 1);
        } else {
          out.add(new Entry(rel, name, size, mime == null ? "" : mime));
        }
      }
    } catch (Exception ignored) {
    }
  }

  private static String findDocId(Context ctx, Uri treeUri, String rel, boolean isDir) {
    ContentResolver cr = ctx.getContentResolver();
    String current = DocumentsContract.getTreeDocumentId(treeUri);
    String[] parts = rel.split("/");
    for (int i = 0; i < parts.length; i++) {
      String part = parts[i];
      if (part.isEmpty()) continue;
      boolean last = (i == parts.length - 1);
      String found = null;
      try (Cursor c = cr.query(childUri(treeUri, current), PROJ, null, null, null)) {
        if (c != null) {
          while (c.moveToNext()) {
            String name = c.getString(1);
            if (part.equals(name)) {
              found = c.getString(0);
              break;
            }
          }
        }
      } catch (Exception ignored) {
      }
      if (found == null) return null;
      current = found;
      if (last && isDir) return current;
    }
    return current;
  }

  static String readBase64(Context ctx, Uri treeUri, String rel) {
    String docId = findDocId(ctx, treeUri, rel, false);
    if (docId == null) return "";
    try (InputStream in = ctx.getContentResolver().openInputStream(docUri(treeUri, docId))) {
      if (in == null) return "";
      ByteArrayOutputStream buf = new ByteArrayOutputStream();
      byte[] chunk = new byte[64 * 1024];
      long total = 0;
      int read;
      while ((read = in.read(chunk)) > 0) {
        total += read;
        if (total > MAX_READ_BYTES) break;
        buf.write(chunk, 0, read);
      }
      return Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP);
    } catch (Exception e) {
      return "";
    }
  }

  private static String guessMime(String name) {
    String lower = name.toLowerCase();
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".gif")) return "image/gif";
    if (lower.endsWith(".json")) return "application/json";
    if (lower.endsWith(".lua") || lower.endsWith(".txt")) return "text/plain";
    if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
    return "application/octet-stream";
  }

  /** Cria (ou substitui) um ficheiro em {@code rel} dentro da árvore. */
  static String writeBase64(Context ctx, Uri treeUri, String rel, String b64) {
    ContentResolver cr = ctx.getContentResolver();
    try {
      int slash = rel.lastIndexOf('/');
      String dir = slash > 0 ? rel.substring(0, slash) : "";
      String name = slash >= 0 ? rel.substring(slash + 1) : rel;
      if (name.isEmpty()) return "err:nome vazio";

      String parentId = DocumentsContract.getTreeDocumentId(treeUri);
      if (!dir.isEmpty()) {
        for (String part : dir.split("/")) {
          if (part.isEmpty()) continue;
          String existing = findChild(ctx, treeUri, parentId, part);
          if (existing == null) {
            Uri created = DocumentsContract.createDocument(
                cr, docUri(treeUri, parentId), DocumentsContract.Document.MIME_TYPE_DIR, part);
            if (created == null) return "err:não criei a pasta " + part;
            parentId = DocumentsContract.getDocumentId(created);
          } else {
            parentId = existing;
          }
        }
      }

      byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
      String existingId = findChild(ctx, treeUri, parentId, name);
      if (existingId != null) {
        try (OutputStream out = cr.openOutputStream(docUri(treeUri, existingId), "wt")) {
          if (out == null) return "err:sem escrita";
          out.write(bytes);
          out.flush();
        }
        return "ok";
      }

      Uri created = DocumentsContract.createDocument(cr, docUri(treeUri, parentId), guessMime(name), name);
      if (created == null) return "err:não criei " + name;
      try (OutputStream out = cr.openOutputStream(created, "wt")) {
        if (out == null) return "err:sem escrita";
        out.write(bytes);
        out.flush();
      }
      return "ok";
    } catch (Exception e) {
      return "err:" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
    }
  }

  private static String findChild(Context ctx, Uri treeUri, String parentId, String name) {
    try (Cursor c = ctx.getContentResolver().query(childUri(treeUri, parentId), PROJ, null, null, null)) {
      if (c == null) return null;
      while (c.moveToNext()) {
        if (name.equals(c.getString(1))) return c.getString(0);
      }
    } catch (Exception ignored) {
    }
    return null;
  }

  static String delete(Context ctx, Uri treeUri, String rel) {
    try {
      String docId = findDocId(ctx, treeUri, rel, false);
      if (docId == null) return "err:não encontrei " + rel;
      boolean ok = DocumentsContract.deleteDocument(ctx.getContentResolver(), docUri(treeUri, docId));
      return ok ? "ok" : "err:não apaguei " + rel;
    } catch (Exception e) {
      return "err:" + (e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
    }
  }

  static byte[] readBytes(Context ctx, Uri uri) throws IOException {
    try (InputStream in = ctx.getContentResolver().openInputStream(uri)) {
      if (in == null) return new byte[0];
      ByteArrayOutputStream buf = new ByteArrayOutputStream();
      byte[] chunk = new byte[64 * 1024];
      int read;
      while ((read = in.read(chunk)) > 0) buf.write(chunk, 0, read);
      return buf.toByteArray();
    }
  }
}
