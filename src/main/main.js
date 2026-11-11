'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, shell } = require('electron');
const store = require('./categories-store');
const { registerIpcHandlers } = require('./ipc-handlers');
const { buildMenu } = require('./menu');
const { attachShortcuts } = require('./shortcuts');
const { attachDownloads } = require('./downloads');
const { registerScheme, attachCategoryProtocol } = require('./category-protocol');

// tem de correr antes de app.whenReady()
registerScheme();

/** @type {BrowserWindow | null} */
let mainWindow = null;

const getWindow = () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null);

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1300,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#05080d',
    title: 'MIST // Toolkit',
    // no pacote o ícone já está embutido no .exe (rcedit); em dev usa o do projeto
    icon: (() => {
      const candidate = path.join(__dirname, '..', '..', 'build', 'icon.ico');
      return fs.existsSync(candidate) ? candidate : undefined;
    })(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: false,
      safeDialogs: true
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  // o renderer nunca navega para fora do ficheiro local
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  attachShortcuts(mainWindow);

  // webviews: sem preload, sem Node, sandbox ligado
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = getWindow();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    await store.init();
    attachCategoryProtocol(store);
    registerIpcHandlers(getWindow);
    attachDownloads(getWindow);
    buildMenu(getWindow);
    createWindow();

    const notice = store.getRecoveryNotice();
    if (notice) {
      mainWindow.webContents.once('did-finish-load', () => {
        mainWindow.webContents.send('store:notice', { message: notice });
      });
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
