'use strict';

/* ══════════════════════════════════════════════════════════════
   Shim injetado nas páginas das ferramentas (Android).

   As ferramentas são exactamente as do desktop. Aqui emula-se o que
   o WebView não tem: escolha de pastas (showDirectoryPicker), leitura
   de <input type=file> via SAF e downloads via bridge nativo.
   ══════════════════════════════════════════════════════════════ */

(function () {
  const host = (window.parent && window.parent !== window && window.parent.mistFiles)
    ? window.parent
    : null;
  const bridge = host ? host.mistFiles : (window.mistFiles || null);
  if (!bridge) return;

  /* ─────────── clipboard (o WebView nem sempre expõe writeText) ─────────── */

  function legacyCopy(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
    document.body.appendChild(area);
    area.focus();
    area.select();
    try { area.setSelectionRange(0, text.length); } catch (e) {}
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    area.remove();
    return ok;
  }

  const clipboard = navigator.clipboard;
  const originalWrite = clipboard && clipboard.writeText ? clipboard.writeText.bind(clipboard) : null;
  const originalRead = clipboard && clipboard.readText ? clipboard.readText.bind(clipboard) : () => Promise.reject(new Error('no read'));

  function writeText(text) {
    const value = String(text);
    return new Promise((resolve, reject) => {
      if (legacyCopy(value)) return resolve();
      if (originalWrite) return originalWrite(value).then(resolve, reject);
      reject(new Error('copy failed'));
    });
  }

  try {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, readText: originalRead },
      configurable: true
    });
  } catch (e) {}

  /* ─────────── mapear accept → mime do Android ─────────── */

  function mimeFor(accept) {
    const value = String(accept || '').toLowerCase();
    if (!value) return '*/*';
    if (value.includes('image/')) return 'image/*';
    if (value.includes('json')) return 'application/json';
    if (value.includes('.lua') || value.includes('text/plain')) return 'text/plain';
    if (value.includes('html')) return 'text/html';
    if (value.includes('csv')) return 'text/csv';
    return '*/*';
  }

  function notify(message) {
    if (window.console) console.warn('[mist] ' + message);
  }

  /**
   * O shell vive noutro realm (iframe): os File têm de ser criados aqui,
   * senão o DataTransfer recusa-os por não serem "File" deste documento.
   */
  function toLocalFile(entry) {
    let file = null;
    if (entry.bytes) {
      try {
        file = new File([entry.bytes], entry.name, { type: entry.type || '' });
      } catch (e) {
        file = null;
      }
    }
    if (!file && entry.file) {
      try {
        file = new File([entry.file], entry.name, { type: entry.type || '' });
      } catch (e) {
        file = entry.file;
      }
    }
    if (!file) file = new File([new Uint8Array(0)], entry.name || 'ficheiro');
    try {
      Object.defineProperty(file, 'webkitRelativePath', { value: entry.rel || entry.name, configurable: true });
    } catch (e) {}
    return file;
  }

  function setFiles(input, entries) {
    const data = new DataTransfer();
    let added = 0;
    entries.forEach((entry) => {
      try {
        data.items.add(toLocalFile(entry));
        added += 1;
      } catch (e) {
        notify('ficheiro ignorado: ' + (entry && entry.name) + ' (' + e.message + ')');
      }
    });
    try {
      input.files = data.files;
    } catch (e) {
      notify('não consegui preencher o input: ' + e.message);
    }
    notify('selecionados ' + added + ' ficheiro(s)');
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function handleFileInput(input) {
    const wantsFolder = input.hasAttribute('webkitdirectory') || input.hasAttribute('directory');
    try {
      if (wantsFolder) {
        const result = await bridge.pickFolder({});
        if (!result.ok) return;
        setFiles(input, result.files);
      } else {
        const result = await bridge.pickFiles({
          multiple: input.multiple === true,
          mime: mimeFor(input.accept)
        });
        if (!result.ok) return;
        setFiles(input, result.files);
      }
    } catch (err) {
      notify(err && err.message ? err.message : 'seleção cancelada');
    }
  }

  /* ─────────── <input type=file> → SAF ─────────── */

  const originalInputClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function patchedClick() {
    if (this.type === 'file') {
      handleFileInput(this);
      return undefined;
    }
    return originalInputClick.apply(this, arguments);
  };

  /* ─────────── <a download> → Downloads do telemóvel ─────────── */

  async function saveFromUrl(name, href) {
    try {
      const response = await fetch(href);
      const blob = await response.blob();
      await bridge.saveFile(name, blob);
    } catch (err) {
      notify('download falhou: ' + (err && err.message ? err.message : 'erro'));
    }
  }

  const originalAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function patchedAnchorClick() {
    const name = this.getAttribute('download');
    const href = this.getAttribute('href') || '';
    if (name && /^(blob:|data:)/.test(href)) {
      saveFromUrl(name, href);
      return undefined;
    }
    return originalAnchorClick.apply(this, arguments);
  };

  /* ─────────── showDirectoryPicker emulado ─────────── */

  if (!window.showDirectoryPicker) {
    window.showDirectoryPicker = function showDirectoryPicker(options) {
      return bridge.pickFolderHandle(options || {});
    };
  }

  /* atalho para as ferramentas que queiram usar o bridge directamente */
  window.mistFiles = bridge;
})();
