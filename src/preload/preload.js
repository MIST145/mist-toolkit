'use strict';

/**
 * Ponte única entre renderer e main.
 * Nenhum acesso direto a fs/Node é exposto; só estas funções.
 */

const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload);

contextBridge.exposeInMainWorld('mist', {
  listCategories: () => invoke('categories:list'),
  saveCategory: (category) => invoke('categories:save', category),
  deleteCategory: (id) => invoke('categories:delete', id),
  reorderCategories: (ids) => invoke('categories:reorder', ids),
  pickHtmlFile: () => invoke('dialog:pick-html-file'),
  readHtml: (id) => invoke('fs:read-html', id),
  openDataFolder: () => invoke('app:open-data-folder'),
  revealDownload: (filePath) => invoke('downloads:reveal', filePath),

  onMenuAction: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('menu:category', listener);
    return () => ipcRenderer.removeListener('menu:category', listener);
  },

  onDownloadProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('download:progress', listener);
    return () => ipcRenderer.removeListener('download:progress', listener);
  },

  onCategoriesChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('categories:changed', listener);
    return () => ipcRenderer.removeListener('categories:changed', listener);
  }
});
