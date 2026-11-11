'use strict';

/**
 * Downloads das ferramentas (iframe de uma categoria HTML) e dos links
 * (webview). Sem isto o Electron guarda o ficheiro em Downloads sem avisar,
 * ou o download fica pendurado quando a ferramenta usa Blob/`<a download>`.
 *
 * Fluxo:
 *   will-download → diálogo "Guardar como" (a não ser em modo automático)
 *   → progresso → toast na app com "Abrir pasta".
 *
 * MIST_DOWNLOAD_AUTOSAVE=1 evita o diálogo (usado pelo test/smoke.js).
 */

const path = require('node:path');
const fs = require('node:fs');
const { app, dialog, session, shell } = require('electron');

const AUTOSAVE = process.env.MIST_DOWNLOAD_AUTOSAVE === '1';
const DEBUG = process.env.MIST_DOWNLOAD_DEBUG === '1';
const debug = (...args) => { if (DEBUG) console.log('[downloads]', ...args); };
/** caminhos que este processo guardou — só esses podem ser revelados */
const savedPaths = new Set();

function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext) || 'download';
  let candidate = path.join(dir, `${base}${ext}`);
  let index = 1;
  while (fs.existsSync(candidate)) candidate = path.join(dir, `${base} (${index++})${ext}`);
  return candidate;
}

function send(win, payload) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('download:progress', payload);
}

function attachDownloads(getWindow) {
  const ses = session.defaultSession;
  if (ses.__mistDownloads) return;
  ses.__mistDownloads = true;

  ses.on('will-download', async (_event, item) => {
    const win = getWindow();
    const suggested = item.getFilename() || 'download';
    const downloadsDir = app.getPath('downloads');
    debug('will-download', { suggested, downloadsDir, autosave: AUTOSAVE, url: item.getURL() });

    if (AUTOSAVE) {
      item.setSavePath(uniquePath(downloadsDir, suggested));
    } else {
      // pausa o item para o diálogo decidir o destino
      item.pause();
      const options = {
        title: 'Guardar ficheiro',
        buttonLabel: 'Guardar',
        defaultPath: path.join(downloadsDir, suggested),
        nameFieldLabel: 'Nome do ficheiro',
        properties: ['showOverwriteConfirmation', 'createDirectory']
      };
      const parent = win && !win.isDestroyed() ? win : undefined;
      const { canceled, filePath } = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options);

      debug('save dialog', { canceled, filePath });
      if (canceled || !filePath) {
        item.cancel();
        return;
      }
      item.setSavePath(filePath);
      item.resume();
    }

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const target = item.getSavePath() || path.join(downloadsDir, suggested);
    const name = path.basename(target);
    const total = item.getTotalBytes();

    send(win, { id, name, path: '', state: 'started', received: 0, total });

    item.on('updated', (_e, state) => {
      send(win, {
        id,
        name,
        path: '',
        state,
        received: item.getReceivedBytes(),
        total: item.getTotalBytes()
      });
    });

    item.once('done', (_e, state) => {
      debug('done', { state, path: item.getSavePath(), bytes: item.getReceivedBytes() });
      const finishedPath = item.getSavePath() || '';
      const completed = state === 'completed' && Boolean(finishedPath);
      if (completed) savedPaths.add(finishedPath);
      send(win, {
        id,
        name: finishedPath ? path.basename(finishedPath) : name,
        path: completed ? finishedPath : '',
        state: completed ? 'completed' : 'failed',
        reason: state,
        received: item.getReceivedBytes(),
        total: item.getTotalBytes()
      });
    });
  });
}

function revealDownload(filePath) {
  if (typeof filePath !== 'string' || !savedPaths.has(filePath)) return false;
  if (!fs.existsSync(filePath)) return false;
  shell.showItemInFolder(filePath);
  return true;
}

module.exports = { attachDownloads, revealDownload };
