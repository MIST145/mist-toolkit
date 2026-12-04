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
  moveCategory: (payload) => invoke('categories:move', payload),
  setGroupCollapsed: (id, collapsed) => invoke('categories:set-collapsed', { id, collapsed }),
  pickHtmlFile: () => invoke('dialog:pick-html-file'),
  importDroppedFiles: (files) => invoke('categories:import-files', files),
  readHtml: (id) => invoke('fs:read-html', id),
  getSettings: () => invoke('settings:get'),
  saveSettings: (payload) => invoke('settings:save', payload),
  openExternal: (url) => invoke('app:open-external', url),
  openDataFolder: () => invoke('app:open-data-folder'),
  revealDownload: (filePath) => invoke('downloads:reveal', filePath),

  onMenuAction: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, action) => callback(action);
    ipcRenderer.on('menu:category', listener);
    return () => ipcRenderer.removeListener('menu:category', listener);
  },

  onStoreNotice: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('store:notice', listener);
    return () => ipcRenderer.removeListener('store:notice', listener);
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
