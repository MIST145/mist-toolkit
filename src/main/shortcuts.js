'use strict';

/**
 * Alt+1..9 tem de funcionar mesmo com o foco dentro do iframe de uma
 * ferramenta (ou do webview de uma categoria Link). O atalho é por isso
 * apanhado no processo main, não apenas na sidebar.
 */

function forwardAltShortcut(event, input, win) {
  if (!win || win.isDestroyed() || !input) return;
  if (input.type !== 'keyDown' || input.isAutoRepeat) return;
  if (!input.alt || input.control || input.meta) return;
  if (!/^[1-9]$/.test(input.key)) return;
  event.preventDefault();
  win.webContents.send('menu:category', 'show:' + input.key);
}

function attachShortcuts(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.on('before-input-event', (event, input) => forwardAltShortcut(event, input, win));
  win.webContents.on('did-attach-webview', (_event, guest) => {
    guest.on('before-input-event', (event, input) => forwardAltShortcut(event, input, win));
  });
}

module.exports = { forwardAltShortcut, attachShortcuts };
