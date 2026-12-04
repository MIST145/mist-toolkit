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
  'categories:move',
  'categories:set-collapsed',
  'dialog:pick-html-file',
  'fs:read-html',
  'app:open-data-folder',
  'downloads:reveal',
  'categories:import-files',
  'settings:get',
  'settings:save',
  'app:open-external'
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

function fail(message) {
  throw Object.assign(new Error(message), { expose: true });
}

function ensureObject(value, message) {
  if (!value || typeof value !== 'object') fail(message);
}

function requireId(value) {
  if (typeof value !== 'string' || !value.trim()) fail('ID inválido.');
  return value.trim();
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
      kind: payload.kind,
      parentId: typeof payload.parentId === 'string' && payload.parentId.trim() ? payload.parentId.trim() : null,
      type: payload.type,
      value: payload.value,
      icon: payload.icon,
      color: payload.color,
      html: payload.html,
      mode: payload.mode,
      fav: payload.fav,
      off: payload.off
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

  wrap('categories:move', async (payload) => {
    ensureObject(payload, 'Movimento inválido.');
    return store.move({
      id: requireId(payload.id),
      parentId: payload.parentId ? requireId(payload.parentId) : null,
      beforeId: payload.beforeId ? requireId(payload.beforeId) : null
    });
  });

  wrap('categories:set-collapsed', async (payload) => {
    ensureObject(payload, 'Grupo inválido.');
    return store.setCollapsed(requireId(payload.id), payload.collapsed === true);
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

  // aceita um .html de qualquer pasta: se estiver fora de html/, é copiado
  wrap('dialog:pick-html-file', async () => {
    const htmlDir = store.htmlDirPath();
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow() ?? undefined, {
      title: 'Escolher ficheiro HTML',
      defaultPath: htmlDir,
      buttonLabel: 'Escolher',
      properties: ['openFile'],
      filters: [
        { name: 'HTML', extensions: ['html', 'htm'] },
        { name: 'Todos os ficheiros', extensions: ['*'] }
      ]
    });
    if (canceled || !filePaths?.length) return { canceled: true };

    const imported = await store.importHtmlFile(filePaths[0]);
    return {
      canceled: false,
      name: imported.name,
      value: imported.value,
      copied: imported.copied,
      size: fs.statSync(filePaths[0]).size
    };
  });

  // ficheiros largados na sidebar: só temos o conteúdo, o caminho fica no main
  wrap('categories:import-files', async (files) => {
    if (!Array.isArray(files) || !files.length) {
      throw Object.assign(new Error('Nada para importar.'), { expose: true });
    }
    if (files.length > 10) throw Object.assign(new Error('Máximo de 10 ficheiros de uma vez.'), { expose: true });

    const created = [];
    for (const file of files) {
      if (!file || typeof file.content !== 'string') continue;
      const rawName = String(file.name || 'ferramenta');
      if (!/\.html?$/i.test(rawName)) continue;

      const { value } = await store.writeImportedHtml(rawName, file.content);
      const pretty = rawName
        .replace(/\.html?$/i, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
      const title = pretty ? pretty.charAt(0).toUpperCase() + pretty.slice(1) : 'Sem título';

      const result = await store.save({ title, subtitle: 'importado', type: 'html', value });
      created.push(result.category);
    }

    if (!created.length) throw Object.assign(new Error('Nenhum ficheiro .html válido.'), { expose: true });
    notify(getWindow());
    return { created: created.map((c) => ({ id: c.id, title: c.title })), categories: store.list() };
  });

  wrap('downloads:reveal', async (filePath) => {
    const ok = revealDownload(filePath);
    if (!ok) throw Object.assign(new Error('Esse ficheiro não foi descarregado nesta sessão.'), { expose: true });
    return { ok: true };
  });

  wrap('settings:get', async () => ({ settings: store.getSettings() }));

  wrap('settings:save', async (payload) => {
    ensureObject(payload, 'Preferências inválidas.');
    return { settings: await store.saveSettings({ home: payload.home }) };
  });

  // abrir um link no navegador do sistema (modo "no browser")
  wrap('app:open-external', async (url) => {
    const target = String(url || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(target)) fail('URL inválido.');
    await shell.openExternal(target);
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
