'use strict';

/**
 * Persistência das categorias.
 *
 * - categories.json + pasta html/ vivem em app.getPath('userData')
 * - no primeiro arranque, as 5 categorias originais são semeadas a partir de
 *   resources/seed (html/*.html + categories.json)
 * - todas as escritas são atómicas (tmp + rename)
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { app } = require('electron');

const HTML_DIR = 'html';
const STORE_FILE = 'categories.json';
const MAX_HTML_BYTES = 8 * 1024 * 1024;
const TYPES = new Set(['html', 'link']);
const MODES = new Set(['app', 'browser', 'ask']);

const DEFAULT_ICON =
  '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>';

let cache = null;

/** Preferências da app (página inicial). Vivem no mesmo categories.json. */
let settings = { home: { id: '', autoId: '' } };

const THEMES = new Set(['mist', 'holograma', 'crt', 'claro', 'synthwave']);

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

/* ─────────────────────────── caminhos ─────────────────────────── */

function paths() {
  const userData = app.getPath('userData');
  return {
    userData,
    htmlDir: path.join(userData, HTML_DIR),
    storeFile: path.join(userData, STORE_FILE)
  };
}

function seedDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'seed')
    : path.join(__dirname, '..', '..', 'resources', 'seed');
}

/* ─────────────────────────── helpers ─────────────────────────── */

function fail(message) {
  const err = new Error(message);
  err.expose = true;
  throw err;
}

function slugify(value) {
  const base = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'categoria';
}

function sanitizeIcon(raw) {
  if (typeof raw !== 'string') return '';
  let svg = raw.trim();
  if (!svg) return '';
  if (!/^<svg[\s>]/i.test(svg)) return '';
  if (svg.length > 4000) return '';
  svg = svg
    .replace(/<\s*script[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*foreignObject[\s\S]*?<\s*\/\s*foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');
  if (!/<\/svg>\s*$/i.test(svg)) return '';
  return svg;
}

function sanitizeColor(raw) {
  if (typeof raw !== 'string') return '';
  const value = raw.trim().toLowerCase();
  if (!value) return '';
  const hex = value.startsWith('#') ? value : `#${value}`;
  if (/^#([0-9a-f]{3})$/.test(hex)) {
    return '#' + hex.slice(1).split('').map((c) => c + c).join('');
  }
  if (/^#([0-9a-f]{6})$/.test(hex)) return hex;
  return '';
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
  } catch {
    fail('URL inválida. Usa um endereço completo, ex.: https://exemplo.com.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    fail('Apenas URLs http:// ou https:// são permitidas.');
  }
  return url.toString();
}

/** Resolve um caminho relativo ("html/x.html") dentro da pasta gerida. */
function resolveInsideHtmlDir({ htmlDir }, relative) {
  const root = path.resolve(htmlDir);
  const cleaned = String(relative || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^html\//, '');
  if (!cleaned || path.isAbsolute(cleaned) || cleaned.split('/').includes('..')) {
    fail('Caminho de ficheiro inválido.');
  }
  if (!/\.html?$/i.test(cleaned)) fail('O ficheiro tem de ser .html ou .htm.');
  const absolute = path.resolve(root, cleaned);
  if (!absolute.startsWith(root + path.sep)) {
    fail('O ficheiro tem de estar dentro da pasta html/.');
  }
  const rel = path.relative(root, absolute).split(path.sep).join('/');
  return { absolute, relative: `${HTML_DIR}/${rel}` };
}

function normalizeCategory(raw) {
  const kind = raw?.kind === 'group' ? 'group' : 'leaf';
  const base = {
    id: typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : crypto.randomUUID(),
    kind,
    title: typeof raw?.title === 'string' ? raw.title.trim() : (kind === 'group' ? 'Grupo' : 'Sem título'),
    subtitle: sanitizeSubtitle(raw?.subtitle),
    icon: sanitizeIcon(raw?.icon) || DEFAULT_ICON,
    color: sanitizeColor(raw?.color),
    parentId: typeof raw?.parentId === 'string' && raw.parentId.trim() ? raw.parentId.trim() : null,
    fav: raw?.fav === true,
    off: raw?.off === true
  };
  if (kind === 'group') {
    return { ...base, collapsed: raw?.collapsed === true, type: null, value: '', mode: null };
  }
  const type = TYPES.has(raw?.type) ? raw.type : 'html';
  return {
    ...base,
    type,
    value: typeof raw?.value === 'string' ? raw.value : '',
    mode: type === 'link' ? (MODES.has(raw?.mode) ? raw.mode : 'app') : null
  };
}

/** Garante pais válidos e quebra ciclos num categories.json editado à mão. */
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
      if (cursor.id === node.id) {
        node.parentId = null;
        break;
      }
      if (visited.has(cursor.id)) break;
      visited.add(cursor.id);
      cursor = cursor.parentId ? byId.get(cursor.parentId) : null;
    }
  }
  return list;
}

async function readStoreRaw(file) {
  const text = await fsp.readFile(file, 'utf8');
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed) ? parsed : parsed?.categories;
  if (!Array.isArray(list)) fail('categories.json inválido.');
  return {
    categories: sanitizeTree(list.map(normalizeCategory)),
    settings: normalizeSettings(parsed?.settings)
  };
}

const BACKUP_SUFFIX = '.bak';

async function writeStore(file, categories, prefs) {
  const payload = JSON.stringify({ version: 3, categories, settings: prefs || settings }, null, 2);
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, payload, 'utf8');
  // guarda o ficheiro que vai ser substituído: é a rede de segurança
  try {
    if (fs.existsSync(file)) await fsp.copyFile(file, file + BACKUP_SUFFIX);
  } catch (err) {
    console.warn('[categories-store] não consegui criar o backup:', err.message);
  }
  await fsp.rename(tmp, file);
}

/* ─────────────────────────── API ─────────────────────────── */

async function ensureSeeded() {
  const { htmlDir, storeFile } = paths();
  await fsp.mkdir(htmlDir, { recursive: true });

  // ficheiros html em falta (o utilizador pode apagá-los)
  const seedHtml = path.join(seedDir(), 'html');
  if (fs.existsSync(seedHtml)) {
    for (const entry of await fsp.readdir(seedHtml)) {
      const target = path.join(htmlDir, entry);
      if (!fs.existsSync(target)) await fsp.copyFile(path.join(seedHtml, entry), target);
    }
  }

  if (!fs.existsSync(storeFile)) {
    const seedStore = path.join(seedDir(), 'categories.json');
    if (fs.existsSync(seedStore)) {
      const seeded = await readStoreRaw(seedStore);
      await writeStore(storeFile, seeded.categories, seeded.settings);
    } else {
      await writeStore(storeFile, []);
    }
  }
  return paths();
}

let recoveryNotice = '';

async function init() {
  const { storeFile } = await ensureSeeded();
  recoveryNotice = '';

  try {
    const loaded = await readStoreRaw(storeFile);
    cache = loaded.categories;
    settings = loaded.settings;
    return cache;
  } catch (err) {
    console.error('[categories-store] categories.json ilegível:', err.message);
  }

  // nunca apagar o que está lá: guarda o inválido e tenta o backup
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const corruptPath = `${storeFile}.corrupt-${stamp}.json`;
  try {
    await fsp.rename(storeFile, corruptPath);
  } catch (err) {
    console.warn('[categories-store] não consegui preservar o ficheiro inválido:', err.message);
  }

  try {
    const loaded = await readStoreRaw(storeFile + BACKUP_SUFFIX);
    cache = loaded.categories;
    settings = loaded.settings;
    await writeStore(storeFile, cache, settings);
    recoveryNotice = `O categories.json estava inválido. Recuperei ${cache.length} categoria(s) do backup; o ficheiro antigo ficou em ${path.basename(corruptPath)}.`;
    console.log('[categories-store] recuperado do backup');
    return cache;
  } catch (err) {
    console.warn('[categories-store] backup indisponível:', err.message);
  }

  cache = [];
  await writeStore(storeFile, cache);
  recoveryNotice = `O categories.json estava inválido e não havia backup utilizável. O ficheiro antigo ficou em ${path.basename(corruptPath)} e comecei com a lista vazia.`;
  return cache;
}

function getRecoveryNotice() {
  return recoveryNotice;
}

function list() {
  return (cache || []).map((c) => ({ ...c }));
}

function getById(id) {
  return (cache || []).find((c) => c.id === id) || null;
}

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
      if (node.parentId === current) {
        ids.push(node.id);
        queue.push(node.id);
      }
    }
  }
  return ids;
}

async function save(input = {}) {
  const { htmlDir, storeFile } = paths();
  await fsp.mkdir(htmlDir, { recursive: true });

  const existing = input.id ? getById(input.id) : null;
  if (input.id && !existing) fail('Categoria não encontrada.');
  if (!existing && cache.length >= 200) fail('Limite de 200 entradas atingido.');

  const previousValue = existing && existing.type === 'html' ? existing.value : null;

  const title = validateTitle(input.title);
  const subtitle = sanitizeSubtitle(input.subtitle);
  const type = TYPES.has(input.type) ? input.type : 'html';
  const icon = sanitizeIcon(input.icon) || existing?.icon || DEFAULT_ICON;
  const color = sanitizeColor(input.color);
  const mode = type === 'link'
    ? (MODES.has(input.mode) ? input.mode : (existing?.mode || 'app'))
    : null;
  const fav = typeof input.fav === 'boolean' ? input.fav : existing?.fav === true;
  const off = typeof input.off === 'boolean' ? input.off : existing?.off === true;

  const kind = input.kind === 'group' ? 'group' : 'leaf';
  const parentId = resolveParent(input.parentId, existing ? existing.id : null);

  if (kind === 'group') {
    if (existing && existing.kind !== 'group' && cache.some((c) => c.parentId === existing.id)) {
      fail('Esta categoria já tem filhos; não pode passar a grupo.');
    }
    if (existing && existing.kind === 'group' && existing.type && !input.force) {
      // grupo existente: mantém-se grupo
    }
    const saved = existing
      ? { ...existing, kind, title, subtitle, icon, color, parentId, type: null, value: '', collapsed: existing.collapsed === true, fav, off, mode: null }
      : { id: crypto.randomUUID(), kind, title, subtitle, icon, color, parentId, type: null, value: '', collapsed: false, fav, off, mode: null };
    cache = existing ? cache.map((c) => (c.id === saved.id ? saved : c)) : [...cache, saved];
    await writeStore(storeFile, cache);
    return { category: { ...saved }, categories: list() };
  }

  if (existing && existing.kind === 'group' && cache.some((c) => c.parentId === existing.id)) {
    fail('Move ou elimina as categorias dentro deste grupo antes de o converter em categoria.');
  }

  let value = '';

  if (type === 'link') {
    value = normalizeUrl(input.value);
  } else if (typeof input.html === 'string' && input.html.trim()) {
    // Opção A: HTML colado → novo ficheiro na pasta gerida
    if (input.html.length > MAX_HTML_BYTES) fail('O HTML colado é demasiado grande (máx. 8 MB).');
    const fileName = `${slugify(title)}-${crypto.randomBytes(3).toString('hex')}.html`;
    const absolute = path.join(htmlDir, fileName);
    if (!absolute.startsWith(htmlDir + path.sep)) fail('Caminho de ficheiro inválido.');
    const tmp = `${absolute}.tmp`;
    await fsp.writeFile(tmp, input.html, 'utf8');
    await fsp.rename(tmp, absolute);
    value = `${HTML_DIR}/${fileName}`;
  } else if (input.value) {
    // Opção B: ficheiro já existente dentro de html/
    const { absolute, relative } = resolveInsideHtmlDir({ htmlDir }, input.value);
    if (!fs.existsSync(absolute)) fail('O ficheiro escolhido já não existe.');
    value = relative;
  } else if (existing && existing.type === 'html' && existing.value) {
    value = existing.value;
  } else {
    fail('Indica o código HTML ou escolhe um ficheiro .html.');
  }

  let saved;
  if (existing) {
    saved = { ...existing, kind: 'leaf', title, subtitle, icon, color, type, value, parentId, mode, fav, off };
    delete saved.collapsed;
    cache = cache.map((c) => (c.id === existing.id ? saved : c));
  } else {
    saved = { id: crypto.randomUUID(), kind: 'leaf', title, subtitle, icon, color, type, value, parentId, mode, fav, off };
    cache = [...cache, saved];
  }

  await writeStore(storeFile, cache);

  // o HTML antigo deixou de ser usado (substituição ou mudança para link)
  const currentValue = type === 'html' ? value : null;
  if (previousValue && previousValue !== currentValue) {
    const stillUsed = cache.some((c) => c.type === 'html' && c.value === previousValue);
    if (!stillUsed) {
      try {
        const { absolute } = resolveInsideHtmlDir({ htmlDir }, previousValue);
        if (fs.existsSync(absolute)) await fsp.unlink(absolute);
      } catch (err) {
        console.warn('[categories-store] não removi o HTML substituído:', err.message);
      }
    }
  }

  return { category: { ...saved }, categories: list() };
}

async function remove(id) {
  const { htmlDir, storeFile } = paths();
  const target = getById(id);
  if (!target) fail('Categoria não encontrada.');

  const removedIds = new Set(subtreeIds(id));
  const removedNodes = cache.filter((c) => removedIds.has(c.id));
  cache = cache.filter((c) => !removedIds.has(c.id));

  let homeChanged = false;
  if (settings.home.id && removedIds.has(settings.home.id)) {
    settings.home.id = '';
    homeChanged = true;
  }
  if (settings.home.autoId && removedIds.has(settings.home.autoId)) {
    settings.home.autoId = '';
    homeChanged = true;
  }

  for (const node of removedNodes) {
    if (node.kind !== 'leaf' || node.type !== 'html' || !node.value) continue;
    const stillUsed = cache.some((c) => c.kind === 'leaf' && c.type === 'html' && c.value === node.value);
    if (stillUsed) continue;
    try {
      const { absolute } = resolveInsideHtmlDir({ htmlDir }, node.value);
      if (fs.existsSync(absolute)) await fsp.unlink(absolute);
    } catch (err) {
      console.warn('[categories-store] não removi o ficheiro associado:', err.message);
    }
  }

  await writeStore(storeFile, cache, homeChanged ? settings : undefined);
  return { categories: list(), removed: removedNodes.length, settings: getSettings() };
}

async function reorder(ids) {
  const { storeFile } = paths();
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
  await writeStore(storeFile, cache);
  return { categories: list() };
}

async function move(input = {}) {
  const { storeFile } = paths();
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
  await writeStore(storeFile, cache);
  return { categories: list() };
}

async function setCollapsed(id, collapsed) {
  const { storeFile } = paths();
  const node = getById(id);
  if (!node || node.kind !== 'group') fail('Grupo não encontrado.');
  node.collapsed = Boolean(collapsed);
  await writeStore(storeFile, cache);
  return { categories: list() };
}

function uniqueFileName(dir, name) {
  const ext = path.extname(name);
  const base = path.basename(name, ext) || 'ferramenta';
  let candidate = `${base}${ext}`;
  let index = 1;
  while (fs.existsSync(path.join(dir, candidate))) candidate = `${base}-${index++}${ext}`;
  return candidate;
}

/** Copia um .html de qualquer pasta do sistema para html/ (sem duplicar se já lá estiver). */
async function importHtmlFile(sourcePath) {
  const { htmlDir } = paths();
  const root = path.resolve(htmlDir);
  await fsp.mkdir(root, { recursive: true });

  const absolute = path.resolve(String(sourcePath || ''));
  const stat = await fsp.stat(absolute).catch(() => null);
  if (!stat || !stat.isFile()) fail('Ficheiro não encontrado.');
  if (!/\.html?$/i.test(absolute)) fail('Escolhe um ficheiro .html ou .htm.');

  if (absolute.startsWith(root + path.sep)) {
    const rel = path.relative(root, absolute).split(path.sep).join('/');
    return { name: path.basename(absolute), value: `${HTML_DIR}/${rel}`, copied: false };
  }

  if (stat.size > MAX_HTML_BYTES) fail('O ficheiro é demasiado grande (máx. 8 MB).');
  const fileName = uniqueFileName(root, path.basename(absolute));
  await fsp.copyFile(absolute, path.join(root, fileName));
  return { name: fileName, value: `${HTML_DIR}/${fileName}`, copied: true };
}

/** Escreve HTML vindo de um drop (o renderer só tem o conteúdo, não o caminho). */
async function writeImportedHtml(suggestedName, html) {
  const { htmlDir } = paths();
  const root = path.resolve(htmlDir);
  await fsp.mkdir(root, { recursive: true });
  if (typeof html !== 'string' || !html.trim()) fail('Ficheiro vazio.');
  if (html.length > MAX_HTML_BYTES) fail('O ficheiro é demasiado grande (máx. 8 MB).');

  const safe = String(suggestedName || 'ferramenta')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\.(html?|HTML?)$/i, '');
  const fileName = uniqueFileName(root, `${slugify(safe)}.html`);
  await fsp.writeFile(path.join(root, fileName), html, 'utf8');
  return { name: fileName, value: `${HTML_DIR}/${fileName}` };
}

async function readHtml(id) {
  const { htmlDir } = paths();
  const category = getById(id);
  if (!category) fail('Categoria não encontrada.');
  if (category.type !== 'html') fail('Esta categoria não é do tipo HTML.');
  const { absolute } = resolveInsideHtmlDir({ htmlDir }, category.value);
  if (!fs.existsSync(absolute)) fail('O ficheiro HTML desta categoria não existe. Edita a categoria para o recriar.');
  const html = await fsp.readFile(absolute, 'utf8');
  return { html, path: category.value };
}

function htmlDirPath() {
  return paths().htmlDir;
}

/* ─────────────────────────── preferências ─────────────────────────── */

function getSettings() {
  return normalizeSettings(settings);
}

async function saveSettings(input = {}) {
  const { storeFile } = paths();
  const home = input && typeof input.home === 'object' && input.home ? input.home : {};
  const theme = typeof input.theme === 'string' ? input.theme : settings.theme;
  settings = normalizeSettings({ theme, home: { ...settings.home, ...home } });
  await writeStore(storeFile, cache || [], settings);
  return getSettings();
}

module.exports = {
  init,
  list,
  getById,
  save,
  remove,
  reorder,
  move,
  setCollapsed,
  readHtml,
  importHtmlFile,
  writeImportedHtml,
  getRecoveryNotice,
  getSettings,
  saveSettings,
  htmlDirPath,
  resolveInsideHtmlDir,
  sanitizeIcon,
  sanitizeColor,
  DEFAULT_ICON
};
