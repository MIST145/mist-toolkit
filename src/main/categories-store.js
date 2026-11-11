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

const DEFAULT_ICON =
  '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>';

let cache = null;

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
  const cleaned = String(relative || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/^html\//, '');
  if (!cleaned || cleaned.includes('..') || path.isAbsolute(cleaned)) {
    fail('Caminho de ficheiro inválido.');
  }
  if (!/\.html?$/i.test(cleaned)) fail('O ficheiro tem de ser .html ou .htm.');
  const absolute = path.resolve(htmlDir, cleaned);
  if (absolute !== path.join(htmlDir, path.basename(absolute)) || !absolute.startsWith(htmlDir + path.sep)) {
    fail('O ficheiro tem de estar dentro da pasta html/.');
  }
  return { absolute, relative: `${HTML_DIR}/${path.basename(absolute)}` };
}

function normalizeCategory(raw) {
  const type = TYPES.has(raw?.type) ? raw.type : 'html';
  const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : crypto.randomUUID();
  return {
    id,
    title: typeof raw?.title === 'string' ? raw.title.trim() : 'Sem título',
    subtitle: sanitizeSubtitle(raw?.subtitle),
    icon: sanitizeIcon(raw?.icon) || DEFAULT_ICON,
    color: sanitizeColor(raw?.color),
    type,
    value: typeof raw?.value === 'string' ? raw.value : ''
  };
}

async function readStoreRaw(file) {
  const text = await fsp.readFile(file, 'utf8');
  const parsed = JSON.parse(text);
  const list = Array.isArray(parsed) ? parsed : parsed?.categories;
  if (!Array.isArray(list)) fail('categories.json inválido.');
  return list.map(normalizeCategory);
}

async function writeStore(file, categories) {
  const payload = JSON.stringify({ version: 1, categories }, null, 2);
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, payload, 'utf8');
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
      await writeStore(storeFile, seeded);
    } else {
      await writeStore(storeFile, []);
    }
  }
  return paths();
}

async function init() {
  const { storeFile } = await ensureSeeded();
  try {
    cache = await readStoreRaw(storeFile);
  } catch (err) {
    console.error('[categories-store] categories.json ilegível, a recomeçar:', err.message);
    cache = [];
    await writeStore(storeFile, cache);
  }
  return cache;
}

function list() {
  return (cache || []).map((c) => ({ ...c }));
}

function getById(id) {
  return (cache || []).find((c) => c.id === id) || null;
}

async function save(input = {}) {
  const { htmlDir, storeFile } = paths();
  await fsp.mkdir(htmlDir, { recursive: true });

  const existing = input.id ? getById(input.id) : null;
  if (input.id && !existing) fail('Categoria não encontrada.');
  if (cache.length >= 40) fail('Limite de 40 categorias atingido.');

  const title = validateTitle(input.title);
  const subtitle = sanitizeSubtitle(input.subtitle);
  const type = TYPES.has(input.type) ? input.type : 'html';
  const icon = sanitizeIcon(input.icon) || existing?.icon || DEFAULT_ICON;
  const color = sanitizeColor(input.color);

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
    saved = { ...existing, title, subtitle, icon, color, type, value };
    cache = cache.map((c) => (c.id === existing.id ? saved : c));
  } else {
    saved = { id: crypto.randomUUID(), title, subtitle, icon, color, type, value };
    cache = [...cache, saved];
  }

  await writeStore(storeFile, cache);
  return { category: { ...saved }, categories: list() };
}

async function remove(id) {
  const { htmlDir, storeFile } = paths();
  const target = getById(id);
  if (!target) fail('Categoria não encontrada.');

  cache = cache.filter((c) => c.id !== id);

  if (target.type === 'html' && target.value) {
    const stillUsed = cache.some((c) => c.type === 'html' && c.value === target.value);
    if (!stillUsed) {
      try {
        const { absolute } = resolveInsideHtmlDir({ htmlDir }, target.value);
        if (fs.existsSync(absolute)) await fsp.unlink(absolute);
      } catch (err) {
        console.warn('[categories-store] não removi o ficheiro associado:', err.message);
      }
    }
  }

  await writeStore(storeFile, cache);
  return { categories: list() };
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

module.exports = {
  init,
  list,
  getById,
  save,
  remove,
  reorder,
  readHtml,
  htmlDirPath,
  resolveInsideHtmlDir,
  sanitizeIcon,
  sanitizeColor,
  DEFAULT_ICON
};
