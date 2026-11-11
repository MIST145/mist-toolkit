'use strict';

/**
 * Menu nativo. As entradas de "Categorias" não mexem no JSON diretamente:
 * pedem ao renderer para abrir o mesmo formulário que o botão "+" da sidebar,
 * para existir um único fluxo de criação/edição/eliminação.
 */

const { app, Menu, dialog, shell } = require('electron');
const store = require('./categories-store');

function send(getWindow, action) {
  const win = getWindow();
  if (win && !win.isDestroyed()) win.webContents.send('menu:category', action);
}

function buildMenu(getWindow) {
  const isDev = !app.isPackaged;

  const template = [
    ...(process.platform === 'darwin'
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' }
          ]
        }]
      : []),
    {
      label: 'Ficheiro',
      submenu: [
        {
          label: 'Abrir pasta de dados',
          click: async () => {
            const dir = store.htmlDirPath();
            await require('node:fs/promises').mkdir(dir, { recursive: true });
            await shell.openPath(dir);
          }
        },
        { type: 'separator' },
        { label: 'Sair', accelerator: 'Alt+F4', click: () => app.quit() }
      ]
    },
    {
      label: 'Categorias',
      submenu: [
        { label: 'Nova categoria…', accelerator: 'CmdOrCtrl+N', click: () => send(getWindow, 'new') },
        { label: 'Editar categoria selecionada…', accelerator: 'CmdOrCtrl+E', click: () => send(getWindow, 'edit') },
        { label: 'Eliminar categoria selecionada…', click: () => send(getWindow, 'delete') },
        { type: 'separator' },
        { label: 'Ir para categoria…', accelerator: 'CmdOrCtrl+K', click: () => send(getWindow, 'palette') },
        { type: 'separator' },
        {
          label: 'Reordenar por arrastar na sidebar',
          enabled: false
        }
      ]
    },
    {
      label: 'Ver',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? [{ type: 'separator' }, { role: 'toggleDevTools' }] : [])
      ]
    },
    {
      label: 'Ajuda',
      submenu: [
        {
          label: 'Sobre MIST // Toolkit',
          click: () => {
            dialog.showMessageBox({
              type: 'info',
              title: 'MIST // Toolkit',
              message: `MIST // Toolkit ${app.getVersion()}`,
              detail:
                `Categorias e HTML em:\n${app.getPath('userData')}\n\n` +
                'HTML: ficheiros em html/ · Link: webview interno.'
            });
          }
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { buildMenu };
