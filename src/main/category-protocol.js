'use strict';

/**
 * Protocolo mist-app:// para as categorias HTML.
 *
 *   mist-app://category/<id>/            → o ficheiro da categoria
 *   mist-app://category/<id>/<resto>     → irmãos (css, js, imagens, json…)
 *
 * Vantagens sobre o `srcdoc` anterior:
 *  - caminhos relativos funcionam (a ferramenta pode carregar ./style.css)
 *  - a categoria fica cross-origin em relação ao shell (não chega a parent.mist)
 *  - cada categoria tem a sua origem, logo o seu próprio localStorage
 *  - o HTML é lido do disco a cada pedido, sem strings gigantes em memória
 */

const path = require('node:path');
const fsp = require('node:fs/promises');
const { protocol, session } = require('electron');
const { withShim } = require('./shim');

const SCHEME = 'mist-app';
const HOST = 'category';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.lua': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.pdf': 'application/pdf'
};

function headersFor(ext) {
  return {
    'content-type': MIME[ext] || 'application/octet-stream',
    // o utilizador edita os ficheiros fora da app: nunca servir de cache
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  };
}

function textResponse(status, message) {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
  });
}

/** Tem de ser chamado antes de app.whenReady(). */
function registerScheme() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
    }
  ]);
}

function attachCategoryProtocol(store) {
  const handler = async (request) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') return textResponse(405, 'Method not allowed');

      const url = new URL(request.url);
      if (url.hostname !== HOST) return textResponse(404, 'Not found');

      const segments = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
      const id = segments.shift();
      const category = store.getById(id);
      if (!category) return textResponse(404, 'Categoria não encontrada');
      if (category.type !== 'html') return textResponse(404, 'Categoria não é HTML');

      const htmlDir = store.htmlDirPath();
      const { absolute } = store.resolveInsideHtmlDir({ htmlDir }, category.value);
      const baseDir = path.dirname(absolute);
      const target = segments.length ? path.resolve(baseDir, segments.join('/')) : absolute;

      const rootReal = await fsp.realpath(htmlDir).catch(() => path.resolve(htmlDir));
      const targetReal = await fsp.realpath(target).catch(() => target);
      if (targetReal !== rootReal && !targetReal.startsWith(rootReal + path.sep)) {
        return textResponse(403, 'Fora da pasta html/');
      }

      const stat = await fsp.stat(targetReal).catch(() => null);
      if (!stat || stat.isDirectory()) return textResponse(404, 'Ficheiro não encontrado');

      const ext = path.extname(targetReal).toLowerCase();
      if (request.method === 'HEAD') return new Response(null, { headers: headersFor(ext) });

      const data = await fsp.readFile(targetReal);
      if (ext === '.html' || ext === '.htm') {
        return new Response(withShim(data.toString('utf8')), { headers: headersFor(ext) });
      }
      return new Response(data, { headers: headersFor(ext) });
    } catch (err) {
      console.error('[mist-app] falha a servir', request.url, err);
      return textResponse(500, 'Erro interno');
    }
  };

  session.defaultSession.protocol.handle(SCHEME, handler);
}

function categoryUrl(id) {
  return `${SCHEME}://${HOST}/${encodeURIComponent(id)}/`;
}

module.exports = { SCHEME, registerScheme, attachCategoryProtocol, categoryUrl };
