'use strict';

/* ══════════════════════════════════════════════════════════════
   Camada de plataforma Android.

   No desktop este ficheiro não faz nada: o preload do Electron já
   definiu window.mist. No Android é aqui que nasce o mesmo objecto
   window.mist, com um store em JS por cima do MistNative.
   ══════════════════════════════════════════════════════════════ */

(function () {
  const N = window.MistNative;
  if (!N) return;

  window.MIST_MOBILE = true;

  const HTML_DIR = 'html';
  const MAX_HTML_BYTES = 8 * 1024 * 1024;
  const MAX_ENTRIES = 200;
  const TYPES = new Set(['html', 'link']);
  const THEMES = new Set(['mist', 'holograma', 'crt', 'claro', 'synthwave']);
  const MODES = new Set(['app', 'browser', 'ask']);
  const DEFAULT_ICON =
    '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>';

  /* ─────────────── helpers ─────────────── */

  function fail(message) {
    const err = new Error(message);
    err.expose = true;
    throw err;
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function slugify(value) {
    const base = String(value || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    return base || 'categoria';
  }

  function sanitizeIcon(raw) {
    if (typeof raw !== 'string') return '';
    let svg = raw.trim();
    if (!svg || !/^<svg[\s>]/i.test(svg) || svg.length > 4000) return '';
    svg = svg
      .replace(/<\s*script[\s\S]*?<\s*\/\s*script\s*>/gi, '')
      .replace(/<\s*foreignObject[\s\S]*?<\s*\/\s*foreignObject\s*>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    if (!/<\/svg>\s*$/i.test(svg)) return '';
    return svg;
  }

  function sanitizeColor(raw) {
    if (typeof raw !== 'string') return '';
    const value = raw.trim().toLowerCase();
    if (!value) return '';
    const hex = value.startsWith('#') ? value : '#' + value;
    if (/^#([0-9a-f]{3})$/.test(hex)) return '#' + hex.slice(1).split('').map((c) => c + c).join('');
    return /^#([0-9a-f]{6})$/.test(hex) ? hex : '';
  }

  function sanitizeSubtitle(value) {
    return typeof value === 'string' ? value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80) : '';
  }

  function validateTitle(value) {
    const title = typeof value === 'string' ? value.replace(/[\r\n\t]+/g, ' ').trim() : '';
    if (!title) fail('O título é obrigatório.');
    if (title.length > 80) fail('O título não pode exceder 80 caracteres.');
    return title;
  }

  function normalizeUrl(value) {
    let url;
    try {
      url = new URL(String(value || '').trim());
    } catch (e) {
      fail('URL inválida. Usa um endereço completo, ex.: https://exemplo.com.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      fail('Apenas URLs http:// ou https:// são permitidas.');
    }
    return url.toString();
  }

  /* ─────────────── ferramentas incluídas no APK ─────────────── */

  const seedToolNames = (() => {
    try {
      return new Set(JSON.parse(N.seedTools() || '[]'));
    } catch (e) {
      return new Set();
    }
  })();

  function isSeedTool(name) {
    return seedToolNames.has(String(name || '').replace(/^html\//, ''));
  }

  /** URL interna de uma categoria HTML (equivalente ao mist-app:// do desktop). */
  function toolUrl(category) {
    const value = String((category && category.value) || '');
    const name = value.replace(/^html\//, '');
    if (isSeedTool(name)) {
      return 'https://appassets.androidplatform.net/assets/tools/' + encodeURIComponent(name);
    }
    return 'https://appassets.androidplatform.net/user/' + encodeURIComponent(name);
  }

  /* ─────────────── store ─────────────── */

  let cache = null;
  let recoveryNotice = '';

  function normalizeCategory(raw) {
    const kind = raw && raw.kind === 'group' ? 'group' : 'leaf';
    const base = {
      id: raw && typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : uuid(),
      kind,
      title: raw && typeof raw.title === 'string' ? raw.title.trim() : (kind === 'group' ? 'Grupo' : 'Sem título'),
      subtitle: sanitizeSubtitle(raw && raw.subtitle),
      icon: sanitizeIcon(raw && raw.icon) || DEFAULT_ICON,
      color: sanitizeColor(raw && raw.color),
      parentId: raw && typeof raw.parentId === 'string' && raw.parentId.trim() ? raw.parentId.trim() : null,
      fav: Boolean(raw && raw.fav === true),
      off: Boolean(raw && raw.off === true)
    };
    if (kind === 'group') return Object.assign({}, base, { collapsed: raw && raw.collapsed === true, type: null, value: '', mode: null });
    const type = TYPES.has(raw && raw.type) ? raw.type : 'html';
    return Object.assign({}, base, {
      type,
      value: raw && typeof raw.value === 'string' ? raw.value : '',
      mode: type === 'link' ? (MODES.has(raw && raw.mode) ? raw.mode : 'app') : null
    });
  }

  function sanitizeTree(list) {
    const byId = new Map(list.map((c) => [c.id, c]));
    for (const node of list) {
      if (!node.parentId) continue;
      const parent = byId.get(node.parentId);
      if (!parent || parent.kind !== 'group' || parent.id === node.id) {
        node.parentId = null;
        continue;
      }
      const visited = new Set();
      let cursor = parent;
      while (cursor) {
        if (cursor.id === node.id) { node.parentId = null; break; }
        if (visited.has(cursor.id)) break;
        visited.add(cursor.id);
        cursor = cursor.parentId ? byId.get(cursor.parentId) : null;
      }
    }
    return list;
  }

  function normalizeSettings(raw) {
    const home = raw && typeof raw.home === 'object' && raw.home ? raw.home : {};
    return {
      theme: THEMES.has(raw && raw.theme) ? raw.theme : 'mist',
      home: {
        id: typeof home.id === 'string' ? home.id : '',
        autoId: typeof home.autoId === 'string' ? home.autoId : ''
      }
    };
  }

  let settings = normalizeSettings(null);

  function parseState(text) {
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : parsed && parsed.categories;
    if (!Array.isArray(list)) fail('categories.json inválido.');
    settings = normalizeSettings(parsed && parsed.settings);
    return sanitizeTree(list.map(normalizeCategory));
  }

  function persist() {
    const payload = JSON.stringify({ version: 3, categories: cache, settings: settings }, null, 2);
    if (!N.saveState(payload)) console.warn('[mobile] não consegui gravar o estado');
  }

  function seed() {
    let list = [];
    try {
      const raw = N.seedCategories();
      if (raw) list = parseState(raw);
    } catch (e) {
      console.warn('[mobile] seed inválido', e);
    }
    cache = list;
    persist();
  }

  function initStore() {
    recoveryNotice = '';
    const raw = N.loadState();
    if (raw) {
      try {
        cache = parseState(raw);
        return;
      } catch (e) {
        console.error('[mobile] categories.json ilegível:', e.message);
      }
    }
    if (raw) {
      const backup = N.loadBackup();
      if (backup) {
        try {
          cache = parseState(backup);
          persist();
          recoveryNotice = 'O categories.json estava inválido. Recuperei ' + cache.length +
            ' categoria(s) do backup anterior.';
          return;
        } catch (e) {
          console.warn('[mobile] backup inválido', e);
        }
      }
      recoveryNotice = 'O categories.json estava inválido e não havia backup utilizável. Comecei com as ferramentas incluídas.';
      seed();
      return;
    }
    seed();
  }

  const list = () => (cache || []).map((c) => Object.assign({}, c));
  const getById = (id) => (cache || []).find((c) => c.id === id) || null;

  function isDescendant(candidateId, ancestorId) {
    const seen = new Set();
    let cursor = getById(candidateId);
    while (cursor && cursor.parentId && !seen.has(cursor.parentId)) {
      seen.add(cursor.parentId);
      if (cursor.parentId === ancestorId) return true;
      cursor = getById(cursor.parentId);
    }
    return false;
  }

  function resolveParent(parentId, selfId) {
    if (!parentId) return null;
    const parent = getById(parentId);
    if (!parent) fail('O grupo escolhido já não existe.');
    if (parent.kind !== 'group') fail('Só um grupo pode conter categorias.');
    if (selfId) {
      if (parent.id === selfId) fail('Um grupo não pode estar dentro de si próprio.');
      if (isDescendant(parent.id, selfId)) fail('Não é possível mover um grupo para dentro de si próprio.');
    }
    return parent.id;
  }

  function subtreeIds(rootId) {
    const ids = [rootId];
    const queue = [rootId];
    while (queue.length) {
      const current = queue.shift();
      for (const node of cache) {
        if (node.parentId === current) { ids.push(node.id); queue.push(node.id); }
      }
    }
    return ids;
  }

  function uniqueUserName(name) {
    const base = slugify(String(name || 'ferramenta').replace(/\.(html?|HTML?)$/i, ''));
    let candidate = base + '.html';
    let index = 1;
    while (N.hasUserHtml(candidate) || isSeedTool(candidate)) candidate = base + '-' + (index++) + '.html';
    return candidate;
  }

  function save(input) {
    input = input || {};
    const existing = input.id ? getById(input.id) : null;
    if (input.id && !existing) fail('Categoria não encontrada.');
    if (!existing && cache.length >= MAX_ENTRIES) fail('Limite de ' + MAX_ENTRIES + ' entradas atingido.');

    const previousValue = existing && existing.type === 'html' ? existing.value : null;
    const title = validateTitle(input.title);
    const subtitle = sanitizeSubtitle(input.subtitle);
    const type = TYPES.has(input.type) ? input.type : 'html';
    const icon = sanitizeIcon(input.icon) || (existing && existing.icon) || DEFAULT_ICON;
    const color = sanitizeColor(input.color);
    const mode = type === 'link'
      ? (MODES.has(input.mode) ? input.mode : (existing && existing.mode) || 'app')
      : null;
    const fav = typeof input.fav === 'boolean' ? input.fav : Boolean(existing && existing.fav);
    const off = typeof input.off === 'boolean' ? input.off : Boolean(existing && existing.off);
    const kind = input.kind === 'group' ? 'group' : 'leaf';
    const parentId = resolveParent(input.parentId, existing ? existing.id : null);

    if (kind === 'group') {
      if (existing && existing.kind !== 'group' && cache.some((c) => c.parentId === existing.id)) {
        fail('Esta categoria já tem filhos; não pode passar a grupo.');
      }
      const saved = existing
        ? Object.assign({}, existing, { kind, title, subtitle, icon, color, parentId, type: null, value: '', collapsed: existing.collapsed === true, fav, off, mode: null })
        : { id: uuid(), kind, title, subtitle, icon, color, parentId, type: null, value: '', collapsed: false, fav, off, mode: null };
      cache = existing ? cache.map((c) => (c.id === saved.id ? saved : c)) : cache.concat([saved]);
      persist();
      return { category: Object.assign({}, saved), categories: list() };
    }

    if (existing && existing.kind === 'group' && cache.some((c) => c.parentId === existing.id)) {
      fail('Move ou elimina as categorias dentro deste grupo antes de o converter em categoria.');
    }

    let value = '';

    if (type === 'link') {
      value = normalizeUrl(input.value);
    } else if (typeof input.html === 'string' && input.html.trim()) {
      if (input.html.length > MAX_HTML_BYTES) fail('O HTML colado é demasiado grande (máx. 8 MB).');
      const fileName = slugify(title) + '-' + Math.random().toString(36).slice(2, 8) + '.html';
      if (!N.writeUserHtml(fileName, input.html)) fail('Não consegui gravar o HTML na pasta da app.');
      value = HTML_DIR + '/' + fileName;
    } else if (input.value) {
      const name = String(input.value).replace(/^html\//, '');
      if (!isSeedTool(name) && !N.hasUserHtml(name)) fail('O ficheiro escolhido já não existe.');
      value = HTML_DIR + '/' + name;
    } else if (existing && existing.type === 'html' && existing.value) {
      value = existing.value;
    } else {
      fail('Indica o código HTML ou escolhe um ficheiro .html.');
    }

    let saved;
    if (existing) {
      saved = Object.assign({}, existing, { kind: 'leaf', title, subtitle, icon, color, type, value, parentId, mode, fav, off });
      delete saved.collapsed;
      cache = cache.map((c) => (c.id === existing.id ? saved : c));
    } else {
      saved = { id: uuid(), kind: 'leaf', title, subtitle, icon, color, type, value, parentId, mode, fav, off };
      cache = cache.concat([saved]);
    }

    persist();

    const currentValue = type === 'html' ? value : null;
    if (previousValue && previousValue !== currentValue) {
      const stillUsed = cache.some((c) => c.type === 'html' && c.value === previousValue);
      const name = String(previousValue).replace(/^html\//, '');
      if (!stillUsed && !isSeedTool(name)) N.deleteUserHtml(name);
    }

    return { category: Object.assign({}, saved), categories: list() };
  }

  function remove(id) {
    const target = getById(id);
    if (!target) fail('Categoria não encontrada.');
    const removedIds = new Set(subtreeIds(id));
    const removedNodes = cache.filter((c) => removedIds.has(c.id));
    cache = cache.filter((c) => !removedIds.has(c.id));
    if (settings.home.id && removedIds.has(settings.home.id)) settings.home.id = '';
    if (settings.home.autoId && removedIds.has(settings.home.autoId)) settings.home.autoId = '';
    for (const node of removedNodes) {
      if (node.kind !== 'leaf' || node.type !== 'html' || !node.value) continue;
      const stillUsed = cache.some((c) => c.kind === 'leaf' && c.type === 'html' && c.value === node.value);
      const name = String(node.value).replace(/^html\//, '');
      if (!stillUsed && !isSeedTool(name)) N.deleteUserHtml(name);
    }
    persist();
    return { categories: list(), removed: removedNodes.length, settings: getSettings() };
  }

  function reorder(ids) {
    if (!Array.isArray(ids) || ids.length !== cache.length) fail('Ordem inválida.');
    const byId = new Map(cache.map((c) => [c.id, c]));
    const next = [];
    for (const id of ids) {
      const category = byId.get(id);
      if (!category) fail('Ordem inválida.');
      byId.delete(id);
      next.push(category);
    }
    if (byId.size !== 0) fail('Ordem inválida.');
    cache = next;
    persist();
    return { categories: list() };
  }

  function move(input) {
    input = input || {};
    const node = getById(input.id);
    if (!node) fail('Categoria não encontrada.');
    const parentId = resolveParent(input.parentId, node.id);
    const beforeId = input.beforeId && input.beforeId !== node.id ? input.beforeId : null;
    const beforeIndex = beforeId ? cache.findIndex((c) => c.id === beforeId) : -1;

    node.parentId = parentId;
    const without = cache.filter((c) => c.id !== node.id);
    if (beforeIndex >= 0) {
      const targetId = cache[beforeIndex].id;
      const insertAt = without.findIndex((c) => c.id === targetId);
      without.splice(insertAt < 0 ? without.length : insertAt, 0, node);
    } else {
      without.push(node);
    }
    cache = without;
    persist();
    return { categories: list() };
  }

  function setCollapsed(id, collapsed) {
    const node = getById(id);
    if (!node || node.kind !== 'group') fail('Grupo não encontrado.');
    node.collapsed = Boolean(collapsed);
    persist();
    return { categories: list() };
  }

  function getSettings() {
    return normalizeSettings(settings);
  }

  function saveSettings(input) {
    const home = input && typeof input.home === 'object' && input.home ? input.home : {};
    const theme = input && typeof input.theme === 'string' ? input.theme : settings.theme;
    settings = normalizeSettings({ theme, home: Object.assign({}, settings.home, home) });
    persist();
    return getSettings();
  }

  function readHtml(id) {
    const category = getById(id);
    if (!category) fail('Categoria não encontrada.');
    if (category.type !== 'html') fail('Esta categoria não é do tipo HTML.');
    const name = String(category.value || '').replace(/^html\//, '');
    if (!name) fail('Esta categoria não tem ficheiro HTML.');
    if (!isSeedTool(name) && !N.hasUserHtml(name)) {
      fail('O ficheiro HTML desta categoria não existe. Edita a categoria para o recriar.');
    }
    return { html: '', path: category.value };
  }

  function importFiles(files) {
    if (!Array.isArray(files) || !files.length) fail('Nada para importar.');
    if (files.length > 10) fail('Máximo de 10 ficheiros de uma vez.');
    const created = [];
    for (const file of files) {
      const content = typeof file === 'string' ? file : file.content;
      const suggested = (file && file.name) || 'ferramenta';
      if (typeof content !== 'string' || !content.trim()) fail('Ficheiro vazio.');
      if (content.length > MAX_HTML_BYTES) fail('O ficheiro é demasiado grande (máx. 8 MB).');
      const fileName = uniqueUserName(suggested);
      if (!N.writeUserHtml(fileName, content)) fail('Não consegui gravar ' + suggested + '.');
      const title = suggested.replace(/\.(html?|HTML?)$/i, '') || 'Ferramenta';
      const saved = {
        id: uuid(), kind: 'leaf', title, subtitle: '',
        icon: DEFAULT_ICON, color: '', type: 'html',
        value: HTML_DIR + '/' + fileName, parentId: null
      };
      cache = cache.concat([saved]);
      created.push(Object.assign({}, saved));
    }
    persist();
    return { created, categories: list() };
  }

  /* ─────────────── bridge de ficheiros (usado pelo shell e pelas ferramentas) ─────────────── */

  const pending = new Map();

  window.__mistResolve = function (reqId, payload) {
    const entry = pending.get(reqId);
    if (!entry) return;
    pending.delete(reqId);
    if (payload && payload.ok) entry.resolve(payload);
    else if (payload && payload.canceled) entry.resolve({ ok: false, canceled: true });
    else entry.reject(new Error((payload && payload.error) || 'Operação cancelada.'));
  };

  function callPicker(start) {
    return new Promise((resolve, reject) => {
      const reqId = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      pending.set(reqId, { resolve, reject });
      try {
        start(reqId);
      } catch (e) {
        pending.delete(reqId);
        reject(e);
      }
    });
  }

  function b64ToBytes(b64) {
    const clean = String(b64 || '');
    if (!clean) return new Uint8Array(0);
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function bytesToB64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  const TEXT_EXT = /\.(json|lua|txt|meta|xml|csv|html?|css|js|md)$/i;
  const IMAGE_EXT = /\.(png|jpg|jpeg|webp|gif|bmp)$/i;

  function makeFile(name, rel, size, bytes) {
    const file = new File([bytes || new Uint8Array(0)], name, { type: '' });
    try { Object.defineProperty(file, 'webkitRelativePath', { value: rel, configurable: true }); } catch (e) {}
    return file;
  }

  /** Lê o conteúdo de uma pasta SAF para File objects (com limites de memória). */
  async function loadFolderFiles(token, entries) {
    const out = [];
    let total = 0;
    const cap = 96 * 1024 * 1024;
    for (const entry of entries) {
      let bytes = null;
      const interesting = IMAGE_EXT.test(entry.name) || TEXT_EXT.test(entry.name);
      const small = entry.size <= 2 * 1024 * 1024;
      if (interesting && small && total < cap) {
        try {
          const b64 = N.readFile(token, entry.rel);
          if (b64) {
            bytes = b64ToBytes(b64);
            total += bytes.length;
          }
        } catch (e) {
          bytes = null;
        }
      }
      out.push({
        name: entry.name,
        rel: entry.rel,
        size: entry.size,
        bytes,
        file: makeFile(entry.name, entry.rel, entry.size, bytes)
      });
    }
    return out;
  }

  function folderHandle(token, name, mode) {
    let entries = null;

    async function refresh() {
      entries = JSON.parse(N.listFolder(token) || '[]');
      return entries;
    }

    function fileHandle(entry) {
      return {
        kind: 'file',
        name: entry.name,
        async getFile() {
          const b64 = N.readFile(token, entry.rel);
          const bytes = b64ToBytes(b64);
          return {
            name: entry.name,
            size: bytes.length,
            type: '',
            async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
            async text() { return new TextDecoder().decode(bytes); }
          };
        },
        async createWritable() {
          let buffer = new Uint8Array(0);
          return {
            async write(data) {
              if (!data) return;
              if (data instanceof Uint8Array) buffer = data;
              else if (data instanceof ArrayBuffer) buffer = new Uint8Array(data);
              else if (typeof data === 'string') buffer = new TextEncoder().encode(data);
              else if (typeof data.arrayBuffer === 'function') buffer = new Uint8Array(await data.arrayBuffer());
              else if (data && data.buffer) buffer = new Uint8Array(data.buffer);
            },
            async close() {
              const result = N.writeFile(token, entry.rel, bytesToB64(buffer));
              if (!String(result).startsWith('ok')) throw new Error(String(result).replace(/^err:/, ''));
              entries = null;
            }
          };
        }
      };
    }

    return {
      kind: 'directory',
      name,
      token,
      mode,
      async *entries() {
        const list = entries || (await refresh());
        for (const entry of list) yield [entry.name, fileHandle(entry)];
      },
      async *values() {
        const list = entries || (await refresh());
        for (const entry of list) yield fileHandle(entry);
      },
      async getFileHandle(fileName, options) {
        const list = entries || (await refresh());
        const found = list.find((entry) => entry.name === fileName);
        if (found) return fileHandle(found);
        if (options && options.create) {
          const created = { name: fileName, rel: fileName, size: 0 };
          list.push(created);
          entries = list;
          return fileHandle(created);
        }
        throw new Error('Ficheiro não encontrado: ' + fileName);
      },
      async removeEntry(fileName) {
        const result = N.deleteFile(token, fileName);
        if (!String(result).startsWith('ok')) throw new Error(String(result).replace(/^err:/, ''));
        entries = null;
      }
    };
  }

  const mistFiles = {
    /** Escolher ficheiros (equivale ao <input type=file>). */
    async pickFiles(options) {
      options = options || {};
      const payload = await callPicker((reqId) => N.pickFiles(reqId, options.multiple !== false, options.mime || '*/*'));
      const files = (payload.files || []).map((entry) => {
        const bytes = b64ToBytes(entry.b64);
        const rel = entry.rel || entry.name;
        return { name: entry.name, rel, size: entry.size, bytes, file: makeFile(entry.name, rel, entry.size, bytes) };
      });
      if (!options.multiple && files.length > 1) return { ok: true, files: files.slice(0, 1) };
      return { ok: true, files };
    },

    /** Escolher uma pasta e receber os ficheiros já como File objects. */
    async pickFolder(options) {
      options = options || {};
      const payload = await callPicker((reqId) => N.pickFolder(reqId, options.write === true));
      const entries = JSON.parse(N.listFolder(payload.token) || '[]');
      const files = await loadFolderFiles(payload.token, entries);
      return { ok: true, token: payload.token, name: payload.name, files, entries };
    },

    /** Handle compatível com a File System Access API (showDirectoryPicker). */
    async pickFolderHandle(options) {
      options = options || {};
      const payload = await callPicker((reqId) => N.pickFolder(reqId, options.write === true));
      return folderHandle(payload.token, payload.name, options.mode || 'read');
    },

    /** Guardar texto/binário na pasta Downloads do telemóvel. */
    async saveFile(name, data) {
      let bytes;
      if (typeof data === 'string') bytes = new TextEncoder().encode(data);
      else if (data instanceof Uint8Array) bytes = data;
      else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
      else if (data && typeof data.arrayBuffer === 'function') bytes = new Uint8Array(await data.arrayBuffer());
      else bytes = new TextEncoder().encode(String(data == null ? '' : data));
      const result = String(N.saveDownload(name || 'download.txt', bytesToB64(bytes)));
      if (!result.startsWith('ok')) throw new Error(result.replace(/^err:/, ''));
      return { ok: true, name: result.slice(3) };
    }
  };

  window.mistFiles = mistFiles;

  /* ─────────────── window.mist (mesma API do preload) ─────────────── */

  const listeners = { notice: [], changed: [], menu: [], download: [] };

  function emit(kind, payload) {
    for (const callback of listeners[kind]) {
      try { callback(payload); } catch (e) { console.error(e); }
    }
  }

  window.mist = {
    listCategories: () => ({ ok: true, data: { categories: list() } }),

    saveCategory: (category) => {
      try {
        return { ok: true, data: save(category) };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Ocorreu um erro inesperado.' };
      }
    },

    deleteCategory: (id) => {
      try {
        return { ok: true, data: remove(id) };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Ocorreu um erro inesperado.' };
      }
    },

    reorderCategories: (ids) => {
      try {
        return { ok: true, data: reorder(ids) };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Ordem inválida.' };
      }
    },

    moveCategory: (payload) => {
      try {
        return { ok: true, data: move(payload) };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Não foi possível mover.' };
      }
    },

    setGroupCollapsed: (id, collapsed) => {
      try {
        return { ok: true, data: setCollapsed(id, collapsed) };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Grupo não encontrado.' };
      }
    },

    pickHtmlFile: async () => {
      try {
        const payload = await callPicker((reqId) => N.pickHtml(reqId));
        return { ok: true, data: payload };
      } catch (err) {
        if (err && /cancel/i.test(err.message || '')) return { ok: true, data: { canceled: true } };
        return { ok: false, error: err.message || 'Não foi possível abrir o ficheiro.' };
      }
    },

    importDroppedFiles: (files) => {
      try {
        return { ok: true, data: importFiles(files) };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Não foi possível importar.' };
      }
    },

    readHtml: (id) => {
      try {
        return { ok: true, data: readHtml(id) };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Não foi possível ler o HTML.' };
      }
    },

    openExternal: (url) => {
      try {
        return { ok: true, data: N.openExternal(url) };
      } catch (err) {
        return { ok: false, error: 'Não foi possível abrir o navegador.' };
      }
    },

    getSettings: () => ({ ok: true, data: { settings: getSettings() } }),

    saveSettings: (payload) => {
      try {
        return { ok: true, data: { settings: saveSettings(payload) } };
      } catch (err) {
        return { ok: false, error: err.expose ? err.message : 'Não foi possível guardar as preferências.' };
      }
    },

    openDataFolder: () => {
      N.toast('No Android as categorias ficam dentro da app (categorias > exportar backup).');
      return { ok: true, data: null };
    },

    revealDownload: () => ({ ok: true, data: null }),

    onMenuAction: (callback) => {
      if (typeof callback === 'function') listeners.menu.push(callback);
      return () => {
        const index = listeners.menu.indexOf(callback);
        if (index >= 0) listeners.menu.splice(index, 1);
      };
    },

    onStoreNotice: (callback) => {
      if (typeof callback !== 'function') return () => {};
      listeners.notice.push(callback);
      if (recoveryNotice) setTimeout(() => callback({ message: recoveryNotice }), 400);
      return () => {};
    },

    onDownloadProgress: (callback) => {
      if (typeof callback === 'function') listeners.download.push(callback);
      return () => {};
    },

    onCategoriesChanged: (callback) => {
      if (typeof callback === 'function') listeners.changed.push(callback);
      return () => {};
    }
  };

  /* ─────────────── utilitários para o renderer ─────────────── */

  window.mistToolUrl = toolUrl;
  window.mistOpenExternal = (url) => N.openExternal(url);
  window.mistOpenLink = (url, title, top) => {
    try {
      return N.openLink(url, title, Number(top) || 0) !== false;
    } catch (e) {
      return false;
    }
  };
  window.mistLinkTop = (top) => {
    try { N.setLinkTop(Number(top) || 0); } catch (e) {}
  };
  window.mistCloseLink = () => {
    try { N.closeLink(); } catch (e) {}
  };
  window.mistLinkVisible = (visible) => {
    try { N.linkVisible(visible); } catch (e) {}
  };
  window.mistReloadLink = () => {
    try { N.reloadLink(); } catch (e) {}
  };
  window.mistAppVersion = () => N.appVersion();

  initStore();

  /* ─────────────── UI móvel: gaveta + barra superior ─────────────── */

  const body = document.body;

  /** A gaveta é do shell: a WebView dos links tem de sair da frente. */
  function setDrawer(open) {
    body.classList.toggle('sb-open', open);
    if (window.mistLinkVisible) window.mistLinkVisible(!open);
  }

  function buildMobileChrome() {
    const scrim = document.createElement('div');
    scrim.className = 'sb-scrim';
    scrim.addEventListener('click', () => setDrawer(false));

    const bar = document.createElement('div');
    bar.className = 'mbar';

    const burger = document.createElement('button');
    burger.type = 'button';
    burger.className = 'mbar-btn';
    burger.setAttribute('aria-label', 'Abrir ferramentas');
    burger.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    burger.addEventListener('click', () => setDrawer(!body.classList.contains('sb-open')));

    const title = document.createElement('span');
    title.className = 'mbar-title';
    title.innerHTML = 'MIST<i>://</i>KIT';

    const search = document.createElement('button');
    search.type = 'button';
    search.className = 'mbar-btn';
    search.setAttribute('aria-label', 'Ir para categoria');
    search.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4 4"/></svg>';
    search.addEventListener('click', () => {
      setDrawer(false);
      if (window.mistLinkVisible) window.mistLinkVisible(false);
      const palette = document.getElementById('paletteOverlay');
      const input = document.getElementById('paletteInput');
      if (palette) palette.hidden = false;
      if (input) {
        input.value = '';
        input.dispatchEvent(new Event('input'));
        setTimeout(() => input.focus(), 40);
      }
    });

    bar.append(burger, title, search);
    body.append(scrim, bar);

    const aside = document.querySelector('.sb');
    if (aside) {
      aside.addEventListener('click', (event) => {
        if (event.target.closest('.item, .add, .mini')) {
          setTimeout(() => setDrawer(false), 120);
        }
      });
    }

    document.addEventListener('click', (event) => {
      if (event.target.closest('#main') && body.classList.contains('sb-open')) {
        setDrawer(false);
      }
    });
  }

  /** Botão físico "voltar": fecha o que estiver aberto antes de sair. */
  window.mistBack = function () {
    const overlays = ['manageOverlay', 'paletteOverlay', 'overlay', 'confirmOverlay'];
    for (const id of overlays) {
      const node = document.getElementById(id);
      if (node && !node.hidden) {
        node.hidden = true;
        if (window.mistLinkVisible) window.mistLinkVisible(true);
        return true;
      }
    }
    if (body.classList.contains('sb-open')) {
      setDrawer(false);
      return true;
    }
    return false;
  };

  window.addEventListener('resize', () => {
    if (window.mistLinkTop) window.mistLinkTop(Math.max(54, Math.round((document.querySelector('.mbar') || { getBoundingClientRect: () => ({ bottom: 54 }) }).getBoundingClientRect().bottom)));
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', buildMobileChrome);
  } else {
    buildMobileChrome();
  }
})();
