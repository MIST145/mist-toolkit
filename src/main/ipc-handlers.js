'use strict';

/**
 * Todos os canais IPC, validados no processo main.
 * Nada de fs/Node no renderer: preload → IPC → aqui.
 */

const path = require('node:path');
const fs = require('node:fs');
const { ipcMain, dialog, shell } = require('electron');
const store = require('./categories-store');
const { revealDownload } = require('./downloads');

const CHANNELS = [
  'categories:list',
  'categories:save',
  'categories:delete',
  'categories:reorder',
  'dialog:pick-html-file',
  'fs:read-html',
  'app:open-data-folder',
  'downloads:reveal'
];

function wrap(channel, handler) {
  ipcMain.handle(channel, async (event, payload) => {
    try {
      const data = await handler(payload, event);
      return { ok: true, data };
    } catch (err) {
      const message = err && err.expose ? err.message : 'Ocorreu um erro inesperado.';
      if (!err?.expose) console.error(`[ipc] ${channel}:`, err);
      return { ok: false, error: message };
    }
  });
}

function registerIpcHandlers(getWindow) {
  // idempotente (recarregamentos em dev não devem duplicar handlers)
  for (const channel of CHANNELS) ipcMain.removeHandler(channel);

  wrap('categories:list', () => ({ categories: store.list() }));

  wrap('categories:save', async (payload) => {
    if (!payload || typeof payload !== 'object') throw Object.assign(new Error('Dados inválidos.'), { expose: true });
    const result = await store.save({
      id: typeof payload.id === 'string' ? payload.id : undefined,
      title: payload.title,
      subtitle: payload.subtitle,
      type: payload.type,
      value: payload.value,
      icon: payload.icon,
      color: payload.color,
      html: payload.html
    });
    notify(getWindow());
    return result;
  });

  wrap('categories:delete', async (id) => {
    if (typeof id !== 'string') throw Object.assign(new Error('ID inválido.'), { expose: true });
    const result = await store.remove(id);
    notify(getWindow());
    return result;
  });

  wrap('categories:reorder', async (ids) => {
    const result = await store.reorder(ids);
    notify(getWindow());
    return result;
  });

  wrap('fs:read-html', async (id) => {
    if (typeof id !== 'string') throw Object.assign(new Error('ID inválido.'), { expose: true });
    return store.readHtml(id);
  });

  wrap('dialog:pick-html-file', async () => {
    const htmlDir = store.htmlDirPath();
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow() ?? undefined, {
      title: 'Escolher ficheiro HTML',
      defaultPath: htmlDir,
      buttonLabel: 'Escolher',
      properties: ['openFile'],
      filters: [{ name: 'HTML', extensions: ['html', 'htm'] }]
    });
    if (canceled || !filePaths?.length) return { canceled: true };

    const chosen = path.resolve(filePaths[0]);
    const inside = chosen.startsWith(htmlDir + path.sep) && path.dirname(chosen) === htmlDir;
    if (!inside) {
      throw Object.assign(
        new Error(`Escolhe um ficheiro dentro de: ${htmlDir}`),
        { expose: true }
      );
    }
    if (!fs.existsSync(chosen)) throw Object.assign(new Error('Ficheiro inexistente.'), { expose: true });
    return {
      canceled: false,
      name: path.basename(chosen),
      value: `html/${path.basename(chosen)}`,
      size: fs.statSync(chosen).size
    };
  });

  wrap('downloads:reveal', async (filePath) => {
    const ok = revealDownload(filePath);
    if (!ok) throw Object.assign(new Error('Esse ficheiro não foi descarregado nesta sessão.'), { expose: true });
    return { ok: true };
  });

  wrap('app:open-data-folder', async () => {
    const htmlDir = store.htmlDirPath();
    await fs.promises.mkdir(htmlDir, { recursive: true });
    await shell.openPath(store.htmlDirPath());
    return { path: htmlDir };
  });
}

function notify(win) {
  if (win && !win.isDestroyed()) win.webContents.send('categories:changed');
}

module.exports = { registerIpcHandlers };
