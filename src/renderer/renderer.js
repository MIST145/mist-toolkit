'use strict';

/* ══════════════════════════════════════════════════════════════
   MIST // Toolkit — renderer
   A sidebar é gerada a partir de categories.json (IPC).
   Cada categoria HTML corre isolada num <iframe> servido por mist-app://, cada
   categoria Link corre isolada num <webview> próprio.
   ══════════════════════════════════════════════════════════════ */

/* ── estado ── */
const state = {
  categories: [],
  currentId: null,
  views: new Map(),
  editingId: null,
  type: 'html',
  src: 'paste',
  pickedValue: '',
  icon: '',
  color: '',
  dragId: null,
  pendingDelete: null,
  mode: 'app',
  homeKind: 'none',
  homePicked: '',
  forceApp: new Set(),
  theme: 'mist',
  settings: { theme: 'mist', home: { id: '', autoId: '' } }
};

const el = {};
['nav', 'main', 'foot', 'empty', 'emptyAdd', 'addBtn', 'overlay', 'modalTitle', 'modalClose',
 'modalCancel', 'modalSave', 'fTitle', 'fSub', 'fIcon', 'typeSeg', 'srcSeg', 'htmlFields',
 'fParent', 'parentField', 'groupHint',
 'iconPreview', 'iconToggle', 'iconName', 'fColor', 'fColorHex', 'colorReset', 'iconPanel',
 'iconSearch', 'iconGrid',
 'pasteWrap', 'fileWrap', 'fHtml', 'fPath', 'fPick', 'linkFields', 'fUrl', 'fErr',
 'linkModeField', 'modeSeg',
 'confirmOverlay', 'confirmText', 'confirmClose', 'confirmCancel', 'confirmOk', 'toasts',
 'paletteOverlay', 'paletteInput', 'paletteList',
 'manageBtn', 'manageOverlay', 'manageClose', 'manageDone', 'mgList',
 'homeSeg', 'homeCatWrap', 'homeCat', 'homeLinkWrap', 'homeLink', 'themeList',
 'homeHtmlWrap', 'homeHtmlPath', 'homeHtmlPick', 'homeSave', 'homeNow']
  .forEach((id) => { el[id] = document.getElementById(id); });

const api = window.mist;
const PENCIL = '<svg viewBox="0 0 24 24"><path d="m4 20 4-1 10-10a2 2 0 0 0-3-3L5 16l-1 4z"/><path d="m14 6 3 3"/></svg>';
const TRASH = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>';
const CHEVRON = '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>';
const ARROW_UP = '<svg viewBox="0 0 24 24"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>';
const ARROW_DOWN = '<svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="m6 13 6 6 6-6"/></svg>';

/* ── biblioteca de ícones (todos com o mesmo traço do original) ── */
const DEFAULT_ICON_SVG = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>';

const ICON_LIBRARY = [
  { id: 'scan', name: 'Scanner', tags: 'lupa procurar pesquisa ficheiros analisar',
    svg: '<svg viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="11.5" cy="11.5" r="3.5"/><path d="m14.2 14.2 3 3"/></svg>' },
  { id: 'convert', name: 'Conversor', tags: 'converter lista setas trocar transformar',
    svg: '<svg viewBox="0 0 24 24"><path d="M4 7h11M4 12h7M4 17h11"/><path d="m16 11 3 3-3 3"/><path d="M19 14h-4"/><path d="m18 5 2 2-2 2"/></svg>' },
  { id: 'pencil', name: 'Renamer', tags: 'lapis editar renomear escrever',
    svg: '<svg viewBox="0 0 24 24"><path d="m4 20 4-1 10-10a2 2 0 0 0-3-3L5 16l-1 4z"/><path d="m14 6 3 3"/></svg>' },
  { id: 'weight', name: 'Peso', tags: 'balança peso items inventario',
    svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2"/><path d="M6 21 8 11h8l2 10z"/><path d="M8 11h8"/></svg>' },
  { id: 'image', name: 'Imagens', tags: 'imagem foto arte icone',
    svg: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="14" height="14" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m17 13-3.5-3.5L7 16"/><circle cx="17" cy="17" r="3.5"/><path d="m19.7 19.7 2.3 2.3"/></svg>' },
  { id: 'translate', name: 'Tradutor', tags: 'traduzir idioma lingua texto',
    svg: '<svg viewBox="0 0 24 24"><path d="M3 5h9M7.5 5v2"/><path d="M10.5 5c0 4-2.8 7-7 8.5"/><path d="M5.5 9c1 2.6 3 4.6 5.5 5.6"/><path d="m12 20 4-10 4 10M13.5 16h5"/></svg>' },
  { id: 'file', name: 'Ficheiro', tags: 'documento ficheiro texto',
    svg: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>' },
  { id: 'folder', name: 'Pasta', tags: 'diretorio pasta arquivos',
    svg: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>' },
  { id: 'list', name: 'Lista', tags: 'linhas lista itens indice',
    svg: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/></svg>' },
  { id: 'code', name: 'Código', tags: 'codigo programar script lua',
    svg: '<svg viewBox="0 0 24 24"><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/></svg>' },
  { id: 'terminal', name: 'Terminal', tags: 'consola linha comandos shell',
    svg: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/></svg>' },
  { id: 'database', name: 'Base de dados', tags: 'dados sql base servidor',
    svg: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>' },
  { id: 'link', name: 'Link', tags: 'ligacao url corrente externo',
    svg: '<svg viewBox="0 0 24 24"><path d="M9.5 14.5a4 4 0 0 1 0-5.7l3-3a4 4 0 0 1 5.7 5.7l-1.8 1.8"/><path d="M14.5 9.5a4 4 0 0 1 0 5.7l-3 3a4 4 0 0 1-5.7-5.7l1.8-1.8"/></svg>' },
  { id: 'globe', name: 'Web', tags: 'mundo internet site web navegador',
    svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.4 2.6 3.6 5.6 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3z"/></svg>' },
  { id: 'grid', name: 'Grelha', tags: 'grelha quadrados apps menu',
    svg: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/></svg>' },
  { id: 'box', name: 'Pacote', tags: 'caixa pacote mod assets',
    svg: '<svg viewBox="0 0 24 24"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>' },
  { id: 'car', name: 'Veículo', tags: 'carro veiculo automovel',
    svg: '<svg viewBox="0 0 24 24"><path d="M4 16v-3.5L6 8h12l2 4.5V16z"/><path d="M7 12h10"/><circle cx="7.5" cy="16" r="1.5"/><circle cx="16.5" cy="16" r="1.5"/></svg>' },
  { id: 'map', name: 'Mapa', tags: 'mapa localizacao mundo',
    svg: '<svg viewBox="0 0 24 24"><path d="m9 4 6 2 5-2v14l-5 2-6-2-5 2V6z"/><path d="M9 4v14M15 6v14"/></svg>' },
  { id: 'users', name: 'Pessoas', tags: 'utilizadores pessoas equipa',
    svg: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"/><path d="M16 5.5a3 3 0 0 1 0 5.8M17.5 15c2.2.5 3.5 2 3.5 5"/></svg>' },
  { id: 'shield', name: 'Segurança', tags: 'escudo protecao permissao',
    svg: '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="m9 12 2 2 4-4"/></svg>' },
  { id: 'settings', name: 'Ajustes', tags: 'definicoes ajustes sliders opcoes',
    svg: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>' },
  { id: 'bolt', name: 'Rápido', tags: 'raio energia rapido performance',
    svg: '<svg viewBox="0 0 24 24"><path d="M13 3 5 14h5l-1 7 8-11h-5z"/></svg>' },
  { id: 'layers', name: 'Camadas', tags: 'camadas niveis stack',
    svg: '<svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/></svg>' },
  { id: 'book', name: 'Documentação', tags: 'livro manual docs guia',
    svg: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5V5.5"/></svg>' },
  { id: 'calc', name: 'Calculadora', tags: 'calculo numeros matematica',
    svg: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8"/><path d="M8 12h1M12 12h1M16 12h.01M8 16h1M12 16h1M16 16h.01"/></svg>' },
  { id: 'chart', name: 'Gráfico', tags: 'grafico estatisticas barras dados',
    svg: '<svg viewBox="0 0 24 24"><path d="M4 4v16h16"/><path d="M8 17v-5M12 17V8M16 17v-3M20 17V6"/></svg>' },
  { id: 'clock', name: 'Tempo', tags: 'relogio tempo historico',
    svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' },
  { id: 'download', name: 'Download', tags: 'descarregar download guardar',
    svg: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>' },
  { id: 'upload', name: 'Upload', tags: 'enviar upload carregar',
    svg: '<svg viewBox="0 0 24 24"><path d="M12 20V9M7 13l5-5 5 5M5 4h14"/></svg>' },
  { id: 'tag', name: 'Etiqueta', tags: 'etiqueta tag preco',
    svg: '<svg viewBox="0 0 24 24"><path d="M12 3H4v8l9 9 8-8z"/><circle cx="8" cy="7" r="1.4"/></svg>' },
  { id: 'cart', name: 'Loja', tags: 'loja carrinho compras items',
    svg: '<svg viewBox="0 0 24 24"><path d="M3 4h2l2.4 10.5A2 2 0 0 0 9.4 16h8.2a2 2 0 0 0 2-1.6L21 8H6"/><circle cx="10" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/></svg>' },
  { id: 'star', name: 'Favorito', tags: 'estrela favorito destaque',
    svg: '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.3 6.5 20.2l1.1-6.2L3 9.6l6.3-.9z"/></svg>' },
  { id: 'bell', name: 'Avisos', tags: 'sino notificacao alerta',
    svg: '<svg viewBox="0 0 24 24"><path d="M18 15V10a6 6 0 1 0-12 0v5l-2 2h16z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>' },
  { id: 'lock', name: 'Bloqueado', tags: 'cadeado bloqueio privado',
    svg: '<svg viewBox="0 0 24 24"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v2"/></svg>' },
  { id: 'camera', name: 'Câmara', tags: 'foto camara captura',
    svg: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-2h6l2 2h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg>' },
  { id: 'music', name: 'Áudio', tags: 'musica som audio',
    svg: '<svg viewBox="0 0 24 24"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>' },
  { id: 'filter', name: 'Filtro', tags: 'filtro funil separar',
    svg: '<svg viewBox="0 0 24 24"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>' },
  { id: 'refresh', name: 'Atualizar', tags: 'recarregar atualizar sincronizar',
    svg: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/></svg>' }
];

const normIcon = (svg) => String(svg || '').replace(/\s+/g, ' ').trim();
const iconIdOf = (svg) => (ICON_LIBRARY.find((i) => normIcon(i.svg) === normIcon(svg)) || {}).id || '';
const iconById = (id) => ICON_LIBRARY.find((i) => i.id === id) || null;

const normalizeHex = (raw) => {
  const value = String(raw || '').trim().toLowerCase();
  if (!value) return '';
  let hex = value.startsWith('#') ? value : '#' + value;
  if (/^#[0-9a-f]{3}$/.test(hex)) hex = '#' + hex.slice(1).split('').map((c) => c + c).join('');
  return /^#[0-9a-f]{6}$/.test(hex) ? hex : '';
};

/* ═══════════════════ sidebar ═══════════════════ */

function childrenOf(parentId) {
  const key = parentId || null;
  return state.categories.filter((node) => (node.parentId || null) === key);
}

/** Aba desativada: continua guardada, só não aparece na sidebar. */
const isOff = (cat) => Boolean(cat && cat.off);

/** Filhos visíveis (uma aba desativada esconde também o que está dentro dela). */
function visibleChildrenOf(parentId) {
  return childrenOf(parentId).filter((node) => !isOff(node));
}

function flattenLeaves() {
  const out = [];
  const walk = (parentId) => {
    for (const node of visibleChildrenOf(parentId)) {
      if (node.kind === 'group') walk(node.id);
      else out.push(node);
    }
  };
  walk(null);
  return out;
}

function leavesUnder(group) {
  const out = [];
  const walk = (parentId) => {
    for (const node of childrenOf(parentId)) {
      if (node.kind === 'group') walk(node.id);
      else out.push(node);
    }
  };
  walk(group.id);
  return out;
}

function isDescendantOf(nodeId, ancestorId) {
  const seen = new Set();
  let cursor = state.categories.find((c) => c.id === nodeId);
  while (cursor && cursor.parentId && !seen.has(cursor.parentId)) {
    seen.add(cursor.parentId);
    if (cursor.parentId === ancestorId) return true;
    cursor = state.categories.find((c) => c.id === cursor.parentId);
  }
  return false;
}

function renderSidebar() {
  el.nav.textContent = '';
  const leaves = flattenLeaves();
  const altOf = new Map(leaves.map((leaf, index) => [leaf.id, index + 1]));

  const buildNode = (cat, depth, container) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.dataset.id = cat.id;
    slot.dataset.kind = cat.kind;
    slot.style.setProperty('--depth', String(depth));
    slot.draggable = true;

    const item = document.createElement('div');
    item.className = 'item';
    item.dataset.id = cat.id;
    item.tabIndex = 0;
    item.setAttribute('role', 'button');
    const alt = altOf.get(cat.id);
    item.title = cat.title + (alt && alt <= 9 ? ' (Alt+' + alt + ')' : '');

    const ico = document.createElement('span');
    ico.className = 'ico';
    ico.innerHTML = cat.icon || '';
    if (cat.color) ico.style.color = cat.color;

    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.appendChild(document.createTextNode(cat.title));
    if (cat.subtitle) {
      const small = document.createElement('small');
      small.textContent = cat.subtitle;
      lbl.appendChild(small);
    }

    if (cat.kind === 'group') {
      const chev = document.createElement('span');
      chev.className = 'chev';
      chev.innerHTML = CHEVRON;
      item.append(chev, ico, lbl);
      item.classList.add('group-item');
      item.setAttribute('aria-expanded', String(!cat.collapsed));
      item.title = cat.title + (cat.collapsed ? ' (fechado)' : ' (aberto)');
      const toggle = () => toggleGroup(cat);
      item.addEventListener('click', toggle);
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggle();
        }
      });
    } else {
      item.append(ico, lbl);
      item.addEventListener('click', () => show(cat.id));
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          show(cat.id);
        }
      });
    }

    if (cat.fav) {
      const mark = document.createElement('span');
      mark.className = 'fav-mark';
      mark.textContent = '★';
      mark.title = 'Favorito';
      item.appendChild(mark);
    }

    const acts = document.createElement('span');
    acts.className = 'acts';

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'mini';
    edit.title = 'Editar ' + (cat.kind === 'group' ? 'grupo' : 'categoria');
    edit.setAttribute('aria-label', 'Editar ' + cat.title);
    edit.innerHTML = PENCIL;
    edit.addEventListener('click', (event) => {
      event.stopPropagation();
      openForm(cat);
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini danger';
    del.title = 'Eliminar ' + (cat.kind === 'group' ? 'grupo' : 'categoria');
    del.setAttribute('aria-label', 'Eliminar ' + cat.title);
    del.innerHTML = TRASH;
    del.addEventListener('click', (event) => {
      event.stopPropagation();
      askDelete(cat);
    });

    if (window.MIST_MOBILE) {
      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'mini';
      up.title = 'Mover para cima';
      up.setAttribute('aria-label', 'Mover ' + cat.title + ' para cima');
      up.innerHTML = ARROW_UP;
      up.addEventListener('click', (event) => {
        event.stopPropagation();
        moveRelative(cat, -1);
      });

      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'mini';
      down.title = 'Mover para baixo';
      down.setAttribute('aria-label', 'Mover ' + cat.title + ' para baixo');
      down.innerHTML = ARROW_DOWN;
      down.addEventListener('click', (event) => {
        event.stopPropagation();
        moveRelative(cat, 1);
      });

      acts.append(up, down);
    }

    acts.append(edit, del);
    slot.append(item, acts);
    container.appendChild(slot);

    slot.addEventListener('dragstart', (event) => {
      state.dragId = cat.id;
      slot.classList.add('dragging');
      event.dataTransfer.effectAllowed = 'move';
      try { event.dataTransfer.setData('text/plain', cat.id); } catch (e) {}
    });
    slot.addEventListener('dragend', () => {
      state.dragId = null;
      slot.classList.remove('dragging');
      clearDropMarks();
    });
    slot.addEventListener('dragover', (event) => {
      if (!state.dragId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const mode = dropMode(slot, cat, event);
      if (mode === 'inside' && isInvalidDrop(cat, 'inside')) return;
      clearDropMarks();
      slot.classList.add(mode === 'inside' ? 'drop-inside' : mode === 'before' ? 'drop-before' : 'drop-after');
    });
    slot.addEventListener('dragleave', () => slot.classList.remove('drop-before', 'drop-after', 'drop-inside'));
    slot.addEventListener('drop', (event) => {
      if (!state.dragId) return;
      event.preventDefault();
      const mode = dropMode(slot, cat, event);
      clearDropMarks();
      applyDrop(cat, mode);
    });

    if (cat.kind === 'group' && !cat.collapsed) {
      for (const child of visibleChildrenOf(cat.id)) buildNode(child, depth + 1, container);
    }
  };

  const roots = visibleChildrenOf(null);
  const favourites = roots.filter((node) => node.fav);
  const others = roots.filter((node) => !node.fav);

  if (favourites.length) {
    const label = document.createElement('div');
    label.className = 'nav-label';
    label.textContent = 'Favoritos';
    el.nav.appendChild(label);
    for (const node of favourites) buildNode(node, 0, el.nav);
    if (others.length) {
      const rest = document.createElement('div');
      rest.className = 'nav-label';
      rest.textContent = 'Tudo';
      el.nav.appendChild(rest);
    }
  }
  for (const node of others) buildNode(node, 0, el.nav);
  updateActive();
}

function clearDropMarks() {
  el.nav.querySelectorAll('.drop-before, .drop-after, .drop-inside')
    .forEach((node) => node.classList.remove('drop-before', 'drop-after', 'drop-inside'));
}

function dropMode(slot, cat, event) {
  const rect = slot.getBoundingClientRect();
  const offset = (event.clientY - rect.top) / Math.max(rect.height, 1);
  if (cat.kind === 'group') {
    if (offset > 0.3 && offset < 0.7) return 'inside';
    return offset <= 0.3 ? 'before' : 'after';
  }
  return offset < 0.5 ? 'before' : 'after';
}

function isInvalidDrop(target, mode) {
  const dragged = state.categories.find((c) => c.id === state.dragId);
  if (!dragged) return true;
  if (dragged.id === target.id) return true;
  if (dragged.kind !== 'group') return false;
  const parentId = mode === 'inside' ? target.id : target.parentId || null;
  if (!parentId) return false;
  return parentId === dragged.id || isDescendantOf(parentId, dragged.id);
}

async function applyDrop(target, mode) {
  const dragged = state.categories.find((c) => c.id === state.dragId);
  if (!dragged || isInvalidDrop(target, mode)) return;

  let payload;
  if (mode === 'inside') {
    payload = { id: dragged.id, parentId: target.id, beforeId: null };
  } else {
    const parentId = target.parentId || null;
    const siblings = childrenOf(parentId);
    const index = siblings.findIndex((node) => node.id === target.id);
    const next = mode === 'after' ? siblings[index + 1] || null : target;
    payload = { id: dragged.id, parentId, beforeId: next ? next.id : null };
  }

  const res = await api.moveCategory(payload);
  if (!res.ok) {
    toast(res.error || 'Não foi possível mover.', 'err');
    return;
  }
  state.categories = res.data.categories;
  renderSidebar();
}

async function moveRelative(cat, delta) {
  const siblings = childrenOf(cat.parentId || null);
  const index = siblings.findIndex((node) => node.id === cat.id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= siblings.length) return;

  const beforeId = delta < 0
    ? siblings[target].id
    : (siblings[target + 1] ? siblings[target + 1].id : null);

  const res = await api.moveCategory({ id: cat.id, parentId: cat.parentId || null, beforeId });
  if (!res.ok) {
    toast(res.error || 'Não foi possível mover.', 'err');
    return;
  }
  state.categories = res.data.categories;
  renderSidebar();
}

/** Altura real da barra superior em CSS px (o Android precisa dela para o overlay). */
function barOffsetCss() {
  const bar = document.querySelector('.mbar');
  const bottom = bar ? bar.getBoundingClientRect().bottom : 0;
  return Math.max(54, Math.round(bottom));
}

function openExternalUrl(url) {
  if (!url) return false;
  if (window.MIST_MOBILE && window.mistOpenExternal) return window.mistOpenExternal(url);
  if (api && api.openExternal) return api.openExternal(url);
  if (window.mistOpenExternal) return window.mistOpenExternal(url);
  return false;
}

/** Abre a página da categoria Link dentro da app (WebView nativa ou <webview>). */
function openLinkInline(category) {
  if (window.MIST_MOBILE) {
    if (!window.mistOpenLink) return false;
    return window.mistOpenLink(category.value, category.title, barOffsetCss());
  }
  if (state.forceApp.has(category.id)) return true;
  state.forceApp.add(category.id);
  invalidateView(category.id);
  show(category.id);
  return true;
}

/** Esconde a página Link nativa enquanto há gaveta/formulário por cima. */
function mobileOverlay(open) {
  if (window.MIST_MOBILE && window.mistLinkVisible) window.mistLinkVisible(!open);
}

/**
 * Android: o link abre numa WebView nativa da própria app; o cartão fica por
 * baixo e serve de rede de segurança (reabrir, abrir no navegador, editar).
 */
function linkCard(category, variant) {
  const box = document.createElement('div');
  box.className = 'view-error link-card';

  const title = document.createElement('h3');
  title.textContent = category.title;

  const text = document.createElement('p');
  text.textContent = category.value;

  const actions = document.createElement('div');
  actions.className = 'row';

  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'btn sm';
  open.textContent = 'Abrir dentro da app';
  open.addEventListener('click', () => openLinkInline(category));

  const external = document.createElement('button');
  external.type = 'button';
  external.className = 'btn sm ghost';
  external.textContent = 'Abrir no navegador';
  external.addEventListener('click', () => openExternalUrl(category.value));

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'btn sm ghost';
  edit.textContent = 'Editar categoria';
  edit.addEventListener('click', () => openForm(category));

  actions.append(open, external, edit);

  const note = document.createElement('p');
  note.className = 'link-note';
  if (variant === 'browser') note.textContent = 'Aberto no navegador do sistema.';
  else if (variant === 'ask') note.textContent = 'Esta categoria pergunta de cada vez. Escolhe como abrir:';
  else note.textContent = 'A abrir dentro da app.';

  box.append(title, text, note, actions);
  return box;
}

async function toggleGroup(group) {
  const next = !group.collapsed;
  group.collapsed = next;
  state.currentId = group.id;
  renderSidebar();
  const res = await api.setGroupCollapsed(group.id, next);
  if (!res.ok) {
    group.collapsed = !next;
    renderSidebar();
    toast(res.error || 'Não foi possível guardar o estado do grupo.', 'err');
    return;
  }
  state.categories = res.data.categories;
  renderSidebar();
}

/* ═══════════════════ vistas ═══════════════════ */

function updateActive() {
  el.nav.querySelectorAll('.item').forEach((item) => {
    item.classList.toggle('on', item.dataset.id === state.currentId);
  });
  const total = flattenLeaves().length;
  if (window.MIST_MOBILE) {
    el.foot.textContent = total
      ? total + ' ferramenta(s) · v' + (window.mistAppVersion ? window.mistAppVersion() : '')
      : 'v' + (window.mistAppVersion ? window.mistAppVersion() : '');
  } else {
    el.foot.textContent = total
      ? 'ALT+1 … ALT+' + Math.min(total, 9) + ' · CTRL+K'
      : 'CTRL+K';
  }
  el.empty.hidden = state.categories.length > 0 || state.currentId !== null;
}

function viewError(section, category, message) {
  section.textContent = '';
  const box = document.createElement('div');
  box.className = 'view-error';

  const title = document.createElement('h3');
  title.textContent = category.title;

  const text = document.createElement('p');
  text.textContent = message || 'Não foi possível carregar esta categoria.';

  const actions = document.createElement('div');
  actions.className = 'row';

  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'btn sm';
  retry.textContent = 'Tentar de novo';
  retry.addEventListener('click', () => {
    invalidateView(category.id);
    show(category.id);
  });

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'btn sm ghost';
  edit.textContent = 'Editar categoria';
  edit.addEventListener('click', () => openForm(category));

  actions.append(retry, edit);
  box.append(title, text, actions);
  section.appendChild(box);
}

async function ensureView(category) {
  const cached = state.views.get(category.id);
  if (cached) return cached;

  const section = document.createElement('section');
  section.className = 'view';
  section.dataset.id = category.id;

  const entry = { section, node: null };
  state.views.set(category.id, entry);

  if (category.type === 'link') {
    const mode = state.forceApp.has(category.id) ? 'app' : (category.mode || 'app');

    if (mode === 'ask') {
      section.appendChild(linkCard(category, 'ask'));
    } else if (mode === 'browser') {
      section.appendChild(linkCard(category, 'browser'));
      openExternalUrl(category.value);
    } else if (window.MIST_MOBILE) {
      // Android: o cartão fica por baixo e a página abre por cima, na própria app
      section.appendChild(linkCard(category, 'app'));
      openLinkInline(category);
    } else {
      const webview = document.createElement('webview');
      webview.className = 'embed-link';
      webview.setAttribute('allowpopups', 'false');
      webview.src = category.value;
      webview.addEventListener('did-fail-load', (event) => {
        if (event.errorCode === -3) return; // abortado por navegação normal
        viewError(section, category, 'A página não abriu (' + (event.errorDescription || 'erro de rede') + ').');
      });
      entry.node = webview;
      section.appendChild(webview);
    }
  } else {
    // pré-check para dar um cartão de erro decente em vez de um iframe vazio
    const res = await api.readHtml(category.id);
    if (!res.ok) {
      viewError(section, category, res.error);
      el.main.appendChild(section);
      return entry;
    }
    const iframe = document.createElement('iframe');
    iframe.setAttribute('title', category.title);
    iframe.setAttribute('allow', 'clipboard-write; clipboard-read');
    // desktop: protocolo próprio (mist-app://); Android: assets do APK ou /user/
    iframe.src = window.MIST_MOBILE
      ? window.mistToolUrl(category)
      : 'mist-app://category/' + encodeURIComponent(category.id) + '/';
    iframe.addEventListener('error', () => viewError(section, category, 'Não foi possível carregar o HTML desta categoria.'));
    entry.node = iframe;
    section.appendChild(iframe);
  }

  el.main.appendChild(section);
  return entry;
}

function invalidateView(id) {
  const entry = state.views.get(id);
  if (!entry) return;
  entry.section.remove();
  state.views.delete(id);
}

function pruneViews() {
  const alive = new Set(state.categories.map((c) => c.id));
  for (const id of [...state.views.keys()]) {
    if (!alive.has(id)) invalidateView(id);
  }
}

async function show(id) {
  const found = state.categories.find((c) => c.id === id);
  if (found && found.kind === 'group') {
    state.currentId = found.id;
    updateActive();
    return;
  }
  const category = found || flattenLeaves()[0];
  if (!category) {
    state.currentId = null;
    updateActive();
    if (window.MIST_MOBILE && window.mistCloseLink) window.mistCloseLink();
    return;
  }

  if (window.MIST_MOBILE && category.type !== 'link' && window.mistCloseLink) {
    window.mistCloseLink();
  }

  const entry = await ensureView(category);
  state.currentId = category.id;

  state.views.forEach((value, key) => {
    value.section.classList.toggle('on', key === category.id);
  });
  updateActive();

  // voltar a uma categoria Link (vista em cache) tem de reabrir a página
  if (window.MIST_MOBILE && category.type === 'link') {
    const mode = state.forceApp.has(category.id) ? 'app' : (category.mode || 'app');
    if (mode === 'app') openLinkInline(category);
  }

  try {
    localStorage.setItem('mist-kit-tab', category.id);
    history.replaceState(null, '', '#' + category.id);
  } catch (e) {}

  setTimeout(() => {
    try { entry.node.focus(); } catch (e) {}
  }, 60);
}

/* ═══════════════════ carregamento ═══════════════════ */

async function reloadCategories({ remember = true, useHome = false } = {}) {
  const res = await api.listCategories();
  if (!res.ok) {
    toast(res.error || 'Não foi possível ler as categorias.', 'err');
    return;
  }
  state.categories = res.data.categories;
  pruneViews();
  renderSidebar();

  if (!state.categories.length) {
    state.currentId = null;
    updateActive();
    return;
  }

  let target = null;
  if (useHome) {
    const homeId = state.settings && state.settings.home ? state.settings.home.id : '';
    if (homeId) {
      target = state.categories.find((c) => c.id === homeId && c.kind !== 'group' && !isOff(c)) || null;
    }
  }
  if (!target && remember && state.currentId) target = state.categories.find((c) => c.id === state.currentId);
  if (!target) {
    let stored = null;
    try { stored = localStorage.getItem('mist-kit-tab'); } catch (e) {}
    target = state.categories.find((c) => c.id === stored) || state.categories[0];
  }
  await show(target.id);
}

/* ═══════════════════ formulário ═══════════════════ */

function setType(type) {
  state.kind = type === 'group' ? 'group' : 'leaf';
  state.type = state.kind === 'group' ? null : (type === 'link' ? 'link' : 'html');
  const active = state.kind === 'group' ? 'group' : state.type;
  el.typeSeg.querySelectorAll('.seg-b').forEach((btn) => {
    const on = btn.dataset.type === active;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  el.htmlFields.hidden = state.kind !== 'leaf' || state.type !== 'html';
  el.linkFields.hidden = state.kind !== 'leaf' || state.type !== 'link';
  el.linkModeField.hidden = state.kind !== 'leaf' || state.type !== 'link';
  el.groupHint.hidden = state.kind !== 'group';
}

/** app = abre dentro da app · browser = abre no navegador · ask = pergunta */
function setMode(mode) {
  state.mode = mode === 'browser' || mode === 'ask' ? mode : 'app';
  el.modeSeg.querySelectorAll('.seg-b').forEach((btn) => {
    const on = btn.dataset.mode === state.mode;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });
}

function setSrc(src) {
  state.src = src === 'file' ? 'file' : 'paste';
  el.srcSeg.querySelectorAll('.seg-b').forEach((btn) => {
    const on = btn.dataset.src === state.src;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  el.pasteWrap.hidden = state.src !== 'paste';
  el.fileWrap.hidden = state.src !== 'file';
}

/* ── seletor de ícone + cor ── */

function updateIconPreview() {
  const preset = iconIdOf(state.icon);
  el.iconPreview.innerHTML = state.icon || DEFAULT_ICON_SVG;
  el.iconPreview.style.color = state.color || 'var(--cyan)';
  el.iconName.textContent = !state.icon ? 'padrão' : preset ? iconById(preset).name : 'personalizado';
  el.iconGrid.querySelectorAll('button[data-id]').forEach((btn) => {
    const on = btn.dataset.id === preset;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  if (document.activeElement !== el.fIcon) {
    el.fIcon.value = preset ? '' : state.icon || '';
  }
}

function renderIconGrid(filter) {
  const q = String(filter || '').trim().toLowerCase();
  const hits = ICON_LIBRARY.filter((icon) => !q || (icon.name + ' ' + icon.tags).toLowerCase().includes(q));
  el.iconGrid.textContent = '';

  if (!hits.length) {
    const empty = document.createElement('p');
    empty.className = 'no-hit';
    empty.textContent = 'Nenhum ícone corresponde a "' + q + '".';
    el.iconGrid.appendChild(empty);
    return;
  }

  for (const icon of hits) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.id = icon.id;
    btn.title = icon.name;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-label', icon.name);
    btn.innerHTML = icon.svg;
    el.iconGrid.appendChild(btn);
  }
  updateIconPreview();
}

function setIcon(svg) {
  state.icon = typeof svg === 'string' ? svg.trim() : '';
  updateIconPreview();
}

function setColor(value, { syncHexField = true } = {}) {
  const hex = normalizeHex(value);
  state.color = hex;
  el.fColor.value = hex || '#00e5ff';
  if (syncHexField) el.fColorHex.value = hex;
  updateIconPreview();
  return Boolean(hex) || !String(value || '').trim();
}

function toggleIconPanel(force) {
  const open = force === undefined ? el.iconPanel.hidden : Boolean(force);
  el.iconPanel.hidden = !open;
  el.iconToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  el.iconToggle.textContent = open ? 'Fechar ícones' : 'Escolher ícone';
  if (open) {
    renderIconGrid(el.iconSearch.value);
    el.iconSearch.focus();
    el.iconSearch.select();
  }
}

function showErr(message) {
  el.fErr.textContent = message;
  el.fErr.hidden = false;
}

function clearErr() {
  el.fErr.textContent = '';
  el.fErr.hidden = true;
}

function openForm(category) {
  state.editingId = category ? category.id : null;
  state.pickedValue = category && category.type === 'html' ? category.value : '';

  state.kind = category ? category.kind : 'leaf';
  el.modalTitle.textContent = category
    ? (category.kind === 'group' ? 'Editar grupo' : 'Editar categoria')
    : 'Nova categoria';
  el.fTitle.value = category ? category.title : '';
  el.fSub.value = category ? category.subtitle : '';
  state.icon = category ? category.icon || '' : '';
  state.color = category ? category.color || '' : '';
  el.iconSearch.value = '';
  toggleIconPanel(false);
  setColor(state.color);
  renderIconGrid('');
  el.fHtml.value = '';
  el.fUrl.value = category && category.type === 'link' ? category.value : '';
  setMode(category && category.type === 'link' ? category.mode || 'app' : 'app');
  el.fPath.value = state.pickedValue || '';
  el.modalSave.textContent = category ? 'Guardar alterações' : 'Criar categoria';

  renderParentOptions(category);
  setType(category ? (category.kind === 'group' ? 'group' : category.type) : 'html');
  setSrc(category && category.type === 'html' ? 'file' : 'paste');
  clearErr();

  el.overlay.hidden = false;
  mobileOverlay(true);
  el.fTitle.focus();
  el.fTitle.select();
}

function closeForm() {
  el.overlay.hidden = true;
  state.editingId = null;
  clearErr();
  mobileOverlay(false);
}

function renderParentOptions(category) {
  const select = el.fParent;
  const selfId = category ? category.id : null;
  const blocked = (group) => selfId && (group.id === selfId || isDescendantOf(group.id, selfId));
  const groups = state.categories.filter((node) => node.kind === 'group' && !blocked(node));

  select.textContent = '';
  const root = document.createElement('option');
  root.value = '';
  root.textContent = '— raiz da sidebar —';
  select.appendChild(root);

  const label = (group) => {
    const chain = [];
    let cursor = group.parentId ? state.categories.find((c) => c.id === group.parentId) : null;
    while (cursor) {
      chain.unshift(cursor.title);
      cursor = cursor.parentId ? state.categories.find((c) => c.id === cursor.parentId) : null;
    }
    return chain.length ? chain.join(' / ') + ' / ' + group.title : group.title;
  };

  for (const group of groups) {
    const option = document.createElement('option');
    option.value = group.id;
    option.textContent = label(group);
    select.appendChild(option);
  }

  select.value = category && category.parentId && groups.some((g) => g.id === category.parentId)
    ? category.parentId
    : '';
  select.disabled = groups.length === 0;
  el.parentField.hidden = false;
}

async function saveForm() {
  clearErr();

  const title = el.fTitle.value.trim();
  if (!title) return showErr('O título é obrigatório.');

  const payload = {
    id: state.editingId || undefined,
    title,
    subtitle: el.fSub.value.trim(),
    icon: state.icon || '',
    color: state.color || '',
    kind: state.kind,
    parentId: el.fParent.value || null,
    type: state.kind === 'group' ? null : state.type
  };

  if (state.kind === 'group') {
    // grupos não têm conteúdo: só nome, ícone, cor e posição
  } else if (state.type === 'link') {
    const url = el.fUrl.value.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return showErr('Usa um URL completo, começando por http:// ou https://.');
    payload.value = url;
    payload.mode = state.mode;
  } else if (state.src === 'paste') {
    const html = el.fHtml.value.trim();
    if (html) {
      payload.html = el.fHtml.value;
    } else if (state.pickedValue) {
      payload.value = state.pickedValue;
    } else {
      return showErr('Cola o código HTML ou escolhe um ficheiro .html.');
    }
  } else {
    if (!state.pickedValue) return showErr('Escolhe um ficheiro .html da pasta html/.');
    payload.value = state.pickedValue;
  }

  const wasNew = !state.editingId;
  el.modalSave.disabled = true;
  const res = await api.saveCategory(payload);
  el.modalSave.disabled = false;

  if (!res.ok) return showErr(res.error || 'Não foi possível guardar.');

  const saved = res.data.category;
  state.categories = res.data.categories;
  state.forceApp.delete(saved.id);
  closeForm();
  invalidateView(saved.id);
  renderSidebar();
  if (saved.kind === 'group') {
    state.currentId = saved.id;
    updateActive();
  } else {
    await show(saved.id);
  }
  const what = saved.kind === 'group' ? 'Grupo' : 'Categoria';
  toast(wasNew ? what + ' "' + saved.title + '" criado.' : what + ' "' + saved.title + '" atualizado.', 'ok');
}

/* ═══════════════════ eliminar ═══════════════════ */

function askDelete(category) {
  state.pendingDelete = category;
  if (category.kind === 'group') {
    const inside = leavesUnder(category).length;
    el.confirmText.textContent = inside
      ? 'Eliminar o grupo "' + category.title + '" e as ' + inside + ' categoria(s) dentro dele? Os ficheiros HTML associados também são apagados.'
      : 'Eliminar o grupo "' + category.title + '"?';
  } else {
    el.confirmText.textContent = category.type === 'html'
      ? 'Eliminar "' + category.title + '" e o ficheiro HTML associado? Esta ação não pode ser anulada.'
      : 'Eliminar "' + category.title + '"? Esta ação não pode ser anulada.';
  }
  el.confirmOverlay.hidden = false;
  mobileOverlay(true);
  el.confirmOk.focus();
}

function closeConfirm() {
  el.confirmOverlay.hidden = true;
  state.pendingDelete = null;
  mobileOverlay(false);
}

async function doDelete() {
  const category = state.pendingDelete;
  if (!category) return;

  el.confirmOk.disabled = true;
  const res = await api.deleteCategory(category.id);
  el.confirmOk.disabled = false;

  if (!res.ok) {
    closeConfirm();
    toast(res.error || 'Não foi possível eliminar.', 'err');
    return;
  }

  state.categories = res.data.categories;
  closeConfirm();
  invalidateView(category.id);
  if (state.currentId === category.id) state.currentId = null;
  renderSidebar();

  if (state.categories.length) {
    const next = state.categories[Math.max(0, state.categories.findIndex((c) => c.id === category.id))] || state.categories[0];
    await show(next.id);
  } else {
    updateActive();
  }
  toast('Categoria "' + category.title + '" eliminada.', 'ok');
}

/* ═══════════════════ toasts ═══════════════════ */

function toast(message, kind, action) {
  const node = document.createElement('div');
  node.className = 'toast ' + (kind === 'err' ? 'err' : 'ok');

  const text = document.createElement('span');
  text.textContent = message;
  node.appendChild(text);

  const life = action ? 9000 : 3200;

  if (action && typeof action.onClick === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-act';
    btn.textContent = action.label || 'Abrir';
    btn.addEventListener('click', () => {
      action.onClick();
      node.classList.add('out');
      setTimeout(() => node.remove(), 260);
    });
    node.appendChild(btn);
  }

  el.toasts.appendChild(node);
  setTimeout(() => {
    node.classList.add('out');
    setTimeout(() => node.remove(), 260);
  }, life);
}

/* ═══════════════════ Ctrl+K: ir para ═══════════════════ */

let paletteItems = [];
let paletteIndex = 0;

function paletteEntries() {
  const leaves = flattenLeaves();
  const parentTitle = (node) => {
    const chain = [];
    let cursor = node.parentId ? state.categories.find((c) => c.id === node.parentId) : null;
    while (cursor && chain.length < 3) {
      chain.unshift(cursor.title);
      cursor = cursor.parentId ? state.categories.find((c) => c.id === cursor.parentId) : null;
    }
    return chain.join(' / ');
  };
  const entries = leaves.map((cat, index) => ({
    kind: 'category',
    id: cat.id,
    label: cat.title,
    hint: (index < 9 ? 'Alt+' + (index + 1) + ' · ' : '') + (parentTitle(cat) || cat.subtitle || cat.type),
    run: () => show(cat.id)
  }));

  for (const group of state.categories.filter((c) => c.kind === 'group')) {
    entries.push({
      kind: 'action',
      label: group.title,
      hint: 'Grupo · ' + leavesUnder(group).length + ' categoria(s)',
      run: () => toggleGroup(group)
    });
  }

  entries.push({
    kind: 'action',
    label: 'Nova categoria',
    hint: 'Ctrl+N',
    run: () => openForm(null)
  });
  if (!window.MIST_MOBILE) {
    entries.push({
      kind: 'action',
      label: 'Abrir pasta de dados',
      hint: 'categories.json e html/',
      run: () => api.openDataFolder()
    });
  }

  return entries;
}

function renderPalette(filter) {
  const q = String(filter || '').trim().toLowerCase();
  paletteItems = paletteEntries().filter((entry) => {
    if (!q) return true;
    return (entry.label + ' ' + (entry.hint || '')).toLowerCase().includes(q);
  });
  paletteIndex = 0;

  el.paletteList.textContent = '';
  if (!paletteItems.length) {
    const empty = document.createElement('p');
    empty.className = 'no-hit';
    empty.textContent = 'Nada encontrado.';
    el.paletteList.appendChild(empty);
    return;
  }

  paletteItems.forEach((entry, index) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'palette-item' + (index === 0 ? ' on' : '');
    btn.dataset.index = String(index);
    btn.setAttribute('role', 'option');

    const label = document.createElement('span');
    label.textContent = entry.label;

    const hint = document.createElement('small');
    hint.textContent = entry.hint || '';

    btn.append(label, hint);
    btn.addEventListener('click', () => runPalette(index));
    el.paletteList.appendChild(btn);
  });
}

function paintPaletteSelection() {
  el.paletteList.querySelectorAll('.palette-item').forEach((node) => {
    const on = Number(node.dataset.index) === paletteIndex;
    node.classList.toggle('on', on);
    node.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) node.scrollIntoView({ block: 'nearest' });
  });
}

function runPalette(index) {
  const entry = paletteItems[index];
  if (!entry) return;
  closePalette();
  entry.run();
}

function openPalette() {
  el.paletteOverlay.hidden = false;
  mobileOverlay(true);
  el.paletteInput.value = '';
  renderPalette('');
  el.paletteInput.focus();
}

function closePalette() {
  el.paletteOverlay.hidden = true;
  mobileOverlay(false);
  paletteItems = [];
}

/* ═══════════════════ importar por drag & drop ═══════════════════ */

async function importDroppedFiles(fileList) {
  const files = [...(fileList || [])].filter((file) => /\.html?$/i.test(file.name));
  if (!files.length) {
    toast('Só consigo importar ficheiros .html.', 'err');
    return;
  }

  const payload = [];
  for (const file of files.slice(0, 10)) {
    try {
      payload.push({ name: file.name, content: await file.text() });
    } catch (err) {
      toast('Não consegui ler ' + file.name + '.', 'err');
    }
  }
  if (!payload.length) return;

  const res = await api.importDroppedFiles(payload);
  if (!res.ok) {
    toast(res.error || 'Não foi possível importar.', 'err');
    return;
  }

  state.categories = res.data.categories;
  pruneViews();
  renderSidebar();
  const last = res.data.created[res.data.created.length - 1];
  if (last) await show(last.id);
  toast(res.data.created.length === 1
    ? 'Categoria "' + last.title + '" criada a partir do ficheiro.'
    : res.data.created.length + ' categorias criadas.', 'ok');
}

/* ═══════════════════ eventos ═══════════════════ */

function bindUi() {
  const sidebar = document.querySelector('.sb');
  let dragDepth = 0;

  sidebar.addEventListener('dragenter', (event) => {
    if (!event.dataTransfer || ![...event.dataTransfer.types].includes('Files')) return;
    dragDepth += 1;
    sidebar.classList.add('dropping');
  });
  sidebar.addEventListener('dragover', (event) => {
    if (!event.dataTransfer || ![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  sidebar.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) sidebar.classList.remove('dropping');
  });
  sidebar.addEventListener('drop', (event) => {
    if (!event.dataTransfer || !event.dataTransfer.files || !event.dataTransfer.files.length) return;
    event.preventDefault();
    dragDepth = 0;
    sidebar.classList.remove('dropping');
    importDroppedFiles(event.dataTransfer.files);
  });

  el.addBtn.addEventListener('click', () => openForm(null));
  el.emptyAdd.addEventListener('click', () => openForm(null));

  el.modalClose.addEventListener('click', closeForm);
  el.modalCancel.addEventListener('click', closeForm);
  el.modalSave.addEventListener('click', saveForm);
  el.overlay.addEventListener('mousedown', (event) => {
    if (event.target === el.overlay) closeForm();
  });

  el.confirmClose.addEventListener('click', closeConfirm);
  el.confirmCancel.addEventListener('click', closeConfirm);
  el.confirmOk.addEventListener('click', doDelete);
  el.confirmOverlay.addEventListener('mousedown', (event) => {
    if (event.target === el.confirmOverlay) closeConfirm();
  });

  el.typeSeg.addEventListener('click', (event) => {
    const btn = event.target.closest('.seg-b');
    if (btn) setType(btn.dataset.type);
  });
  el.srcSeg.addEventListener('click', (event) => {
    const btn = event.target.closest('.seg-b');
    if (btn) setSrc(btn.dataset.src);
  });

  el.modeSeg.addEventListener('click', (event) => {
    const btn = event.target.closest('.seg-b');
    if (btn) setMode(btn.dataset.mode);
  });

  /* ── gestão ── */
  el.manageBtn.addEventListener('click', () => {
    if (document.body.classList.contains('sb-open')) document.body.classList.remove('sb-open');
    openManage();
  });
  el.manageClose.addEventListener('click', closeManage);
  el.manageDone.addEventListener('click', closeManage);
  el.manageOverlay.addEventListener('mousedown', (event) => {
    if (event.target === el.manageOverlay) closeManage();
  });

  el.homeSeg.addEventListener('click', (event) => {
    const btn = event.target.closest('.seg-b');
    if (btn) setHomeKind(btn.dataset.home, homeTarget());
  });

  el.homeSave.addEventListener('click', saveHome);

  el.homeHtmlPick.addEventListener('click', async () => {
    const res = await api.pickHtmlFile();
    if (!res.ok) return toast(res.error || 'Não foi possível abrir o explorador.', 'err');
    if (res.data.canceled) return;
    state.homePicked = res.data.value;
    el.homeHtmlPath.value = res.data.value;
    if (res.data.copied) toast('Copiado para html/ como ' + res.data.name, 'ok');
  });

  el.fPick.addEventListener('click', async () => {
    const res = await api.pickHtmlFile();
    if (!res.ok) return showErr(res.error || 'Não foi possível abrir o explorador.');
    if (res.data.canceled) return;
    state.pickedValue = res.data.value;
    el.fPath.value = res.data.value;
    if (!el.fTitle.value.trim()) el.fTitle.value = res.data.name.replace(/\.html?$/i, '');
    if (res.data.copied) toast('Copiado para html/ como ' + res.data.name, 'ok');
    clearErr();
  });

  el.paletteInput.addEventListener('input', () => renderPalette(el.paletteInput.value));
  el.paletteInput.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!paletteItems.length) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      paletteIndex = (paletteIndex + delta + paletteItems.length) % paletteItems.length;
      paintPaletteSelection();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      runPalette(paletteIndex);
    }
  });
  el.paletteOverlay.addEventListener('mousedown', (event) => {
    if (event.target === el.paletteOverlay) closePalette();
  });

  el.iconToggle.addEventListener('click', () => toggleIconPanel());

  el.iconSearch.addEventListener('input', () => renderIconGrid(el.iconSearch.value));

  el.iconGrid.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-id]');
    if (!btn) return;
    const icon = iconById(btn.dataset.id);
    if (icon) setIcon(icon.svg);
  });

  el.iconGrid.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const buttons = [...el.iconGrid.querySelectorAll('button[data-id]')];
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    event.preventDefault();
    const next = buttons[(index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length];
    next.focus();
  });

  el.fColor.addEventListener('input', () => setColor(el.fColor.value));

  el.fColorHex.addEventListener('input', () => {
    const raw = el.fColorHex.value.trim();
    if (!raw) {
      state.color = '';
      el.fColor.value = '#00e5ff';
      updateIconPreview();
      return;
    }
    const hex = normalizeHex(raw);
    if (!hex) return;
    state.color = hex;
    el.fColor.value = hex;
    updateIconPreview();
  });

  el.colorReset.addEventListener('click', () => {
    setColor('');
    el.fColorHex.value = '';
    clearErr();
  });

  el.fIcon.addEventListener('input', () => {
    const svg = el.fIcon.value.trim();
    if (!svg) {
      state.icon = '';
      updateIconPreview();
      return;
    }
    if (/^<svg[\s>]/i.test(svg) && /<\/svg>\s*$/i.test(svg)) {
      state.icon = svg;
      updateIconPreview();
    }
  });

  api.onStoreNotice((payload) => {
    if (payload && payload.message) toast(payload.message, 'err', {
      label: 'Abrir pasta',
      onClick: () => api.openDataFolder()
    });
  });

  api.onDownloadProgress((payload) => {
    if (!payload || !payload.state) return;

    if (payload.state === 'completed') {
      toast('Descarregado: ' + payload.name, 'ok', {
        label: 'Abrir pasta',
        onClick: () => api.revealDownload(payload.path)
      });
      return;
    }

    if (payload.state === 'failed') {
      const reason = payload.reason === 'cancelled' ? 'cancelado' : payload.reason || 'erro';
      toast('Download falhou: ' + payload.name + ' (' + reason + ')', 'err');
    }
  });

  el.fTitle.addEventListener('input', clearErr);

  el.overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.target === el.fTitle || event.target === el.fSub || event.target === el.fUrl)) {
      event.preventDefault();
      saveForm();
    }
  });

  window.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (el.paletteOverlay.hidden) openPalette();
      else closePalette();
      return;
    }

    if (event.key === 'Escape') {
      if (!el.manageOverlay.hidden) return closeManage();
      if (!el.paletteOverlay.hidden) return closePalette();
      if (!el.confirmOverlay.hidden) return closeConfirm();
      if (!el.overlay.hidden) return closeForm();
    }
    if (event.altKey && /^[1-9]$/.test(event.key)) {
      const category = flattenLeaves()[Number(event.key) - 1];
      if (category) {
        event.preventDefault();
        show(category.id);
      }
    }
  });
}

/* ═══════════════════ temas ═══════════════════ */

const THEMES = [
  { id: 'mist', name: 'MIST', desc: 'Original: azul aço, cantos vivos, mono.', dots: ['#05080d', '#00e5ff', '#c9e8f2'] },
  { id: 'holograma', name: 'Holograma', desc: 'Violeta com grelha e brilhos ciano.', dots: ['#0a0a16', '#007bff', '#00f7ff'] },
  { id: 'crt', name: 'CRT Âmbar', desc: 'Terminal antigo, scanlines e fósforo âmbar.', dots: ['#0b0803', '#ffb000', '#ffd98a'] },
  { id: 'claro', name: 'Claro', desc: 'Papel, tinta escura, sombras suaves.', dots: ['#f3f0e8', '#2f5bd7', '#1d2433'] },
  { id: 'synthwave', name: 'Synthwave', desc: 'Magenta e violeta, cantos largos.', dots: ['#12002b', '#ff2d95', '#7b2ff7'] }
];

function applyTheme(id) {
  state.theme = THEMES.some((t) => t.id === id) ? id : 'mist';
  document.documentElement.setAttribute('data-theme', state.theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', state.theme === 'claro' ? '#f3f0e8' : state.theme === 'crt' ? '#0b0803' : state.theme === 'synthwave' ? '#12002b' : state.theme === 'holograma' ? '#0a0a16' : '#05080d');
}

function renderThemes() {
  el.themeList.textContent = '';
  for (const theme of THEMES) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'th-card' + (state.theme === theme.id ? ' on' : '');
    card.dataset.theme = theme.id;
    card.setAttribute('aria-pressed', state.theme === theme.id ? 'true' : 'false');
    const dots = document.createElement('span');
    dots.className = 'th-dots';
    for (const color of theme.dots) {
      const dot = document.createElement('i');
      dot.style.background = color;
      dots.appendChild(dot);
    }
    const name = document.createElement('b');
    name.textContent = theme.name;
    const desc = document.createElement('small');
    desc.textContent = theme.desc;
    card.append(dots, name, desc);
    card.addEventListener('click', () => chooseTheme(theme.id));
    el.themeList.appendChild(card);
  }
}

async function chooseTheme(id) {
  applyTheme(id);
  renderThemes();
  if (!api.saveSettings) return;
  const res = await api.saveSettings({ theme: id });
  if (!res || !res.ok) return toast('Tema aplicado, mas não ficou guardado.', 'err');
  state.settings = res.data.settings;
}

/* ═══════════════════ gestão ═══════════════════ */

const HOME_ICON = '<svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7"/><path d="M6 10v10h12V10"/></svg>';
const STAR_ICON = '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.7 6.3.9-4.6 4.4 1.1 6.2L12 17.3 6.5 20.2l1.1-6.2L3 9.6l6.3-.9z"/></svg>';
const MODE_LABEL = { app: 'na app', browser: 'no browser', ask: 'pergunta' };

function openManage() {
  if (!state.categories.length && !state.settings) return;
  el.manageOverlay.hidden = false;
  mobileOverlay(true);
  renderManage();
}

function closeManage() {
  el.manageOverlay.hidden = true;
  mobileOverlay(false);
}

function homeTarget() {
  const id = state.settings && state.settings.home ? state.settings.home.id : '';
  if (!id) return null;
  return state.categories.find((c) => c.id === id) || null;
}

function autoHomeId() {
  return (state.settings && state.settings.home && state.settings.home.autoId) || '';
}

function setHomeKind(kind, target) {
  state.homeKind = kind === 'category' || kind === 'link' || kind === 'html' ? kind : 'none';
  el.homeSeg.querySelectorAll('.seg-b').forEach((btn) => {
    const on = btn.dataset.home === state.homeKind;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  el.homeCatWrap.hidden = state.homeKind !== 'category';
  el.homeLinkWrap.hidden = state.homeKind !== 'link';
  el.homeHtmlWrap.hidden = state.homeKind !== 'html';

  if (state.homeKind === 'category') {
    const leaves = state.categories.filter((c) => c.kind !== 'group');
    el.homeCat.textContent = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = '— primeira da lista —';
    el.homeCat.appendChild(none);
    for (const leaf of leaves) {
      const option = document.createElement('option');
      option.value = leaf.id;
      option.textContent = leaf.title + (isOff(leaf) ? ' (desativada)' : '');
      el.homeCat.appendChild(option);
    }
    el.homeCat.value = target && target.id !== autoHomeId() ? target.id : '';
    el.homeCat.disabled = leaves.length === 0;
  }

  if (state.homeKind === 'link') {
    if (target && target.type === 'link') el.homeLink.value = target.value;
    else if (!el.homeLink.value.trim()) el.homeLink.value = 'https://mist145.github.io/';
  }

  if (state.homeKind === 'html') {
    if (target && target.type === 'html') state.homePicked = target.value;
    el.homeHtmlPath.value = state.homePicked || '';
  }
}

function renderManage() {
  const target = homeTarget();
  let kind = 'none';
  if (target) {
    kind = target.id === autoHomeId() ? (target.type === 'html' ? 'html' : 'link') : 'category';
  }
  setHomeKind(kind, target);
  renderThemes();
  el.homeNow.textContent = target ? 'Agora: ' + target.title : 'Agora: primeira categoria da lista';
  renderManageList();
}

function renderManageList() {
  el.mgList.textContent = '';
  if (!state.categories.length) {
    const empty = document.createElement('p');
    empty.className = 'mg-empty';
    empty.textContent = 'Ainda não há nada criado.';
    el.mgList.appendChild(empty);
    return;
  }

  const depthOf = (cat) => {
    let depth = 0;
    let cursor = cat;
    const seen = new Set();
    while (cursor && cursor.parentId && !seen.has(cursor.parentId)) {
      seen.add(cursor.parentId);
      cursor = state.categories.find((c) => c.id === cursor.parentId);
      depth += 1;
    }
    return depth;
  };

  const rows = [...state.categories].sort((a, b) => {
    if (a.kind === 'group' && b.kind !== 'group') return -1;
    if (b.kind === 'group' && a.kind !== 'group') return 1;
    return 0;
  });

  for (const cat of rows) {
    const row = document.createElement('div');
    row.className = 'mg-row' + (isOff(cat) ? ' off' : '');
    row.dataset.id = cat.id;

    const ico = document.createElement('span');
    ico.className = 'mg-ico';
    ico.innerHTML = cat.icon || DEFAULT_ICON_SVG;
    if (cat.color) ico.style.color = cat.color;

    const txt = document.createElement('span');
    txt.className = 'mg-txt';
    const name = document.createElement('b');
    name.textContent = (depthOf(cat) ? '· ' : '') + cat.title;
    const meta = document.createElement('small');
    if (cat.kind === 'group') meta.textContent = 'grupo' + (cat.collapsed ? ' · fechado' : '');
    else if (cat.type === 'link') meta.textContent = 'link · ' + (MODE_LABEL[cat.mode || 'app'] || 'na app');
    else meta.textContent = 'html';
    if (cat.fav) meta.textContent += ' · favorito';
    txt.append(name, meta);

    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'mini' + (cat.fav ? ' star-on' : '');
    star.innerHTML = STAR_ICON;
    star.title = cat.fav ? 'Remover dos favoritos' : 'Marcar como favorito';
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', cat.fav ? 'true' : 'false');
    star.addEventListener('click', () => patchCategory(cat, { fav: !cat.fav }));

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mg-sw';
    toggle.setAttribute('aria-pressed', isOff(cat) ? 'false' : 'true');
    toggle.title = isOff(cat) ? 'Mostrar na sidebar' : 'Esconder da sidebar';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.addEventListener('click', () => patchCategory(cat, { off: !isOff(cat) }));

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'mini';
    edit.innerHTML = PENCIL;
    edit.title = 'Editar';
    edit.setAttribute('aria-label', 'Editar ' + cat.title);
    edit.addEventListener('click', () => {
      closeManage();
      openForm(cat);
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini danger';
    del.innerHTML = TRASH;
    del.title = 'Eliminar';
    del.setAttribute('aria-label', 'Eliminar ' + cat.title);
    del.addEventListener('click', () => {
      closeManage();
      askDelete(cat);
    });

    row.append(ico, txt, star, toggle, edit, del);
    el.mgList.appendChild(row);
  }
}

async function patchCategory(cat, patch) {
  const payload = Object.assign({}, cat, patch);
  const res = await api.saveCategory(payload);
  if (!res.ok) {
    toast(res.error || 'Não foi possível guardar.', 'err');
    return;
  }
  state.categories = res.data.categories;
  renderSidebar();
  renderManage();
}

async function saveHome() {
  const kind = state.homeKind;
  const previous = state.settings.home || { id: '', autoId: '' };
  let home = { id: previous.id || '', autoId: previous.autoId || '' };

  if (kind === 'none') {
    home.id = '';
  } else if (kind === 'category') {
    home.id = el.homeCat.value || '';
  } else {
    const isLink = kind === 'link';
    const autoId = previous.autoId;
    const existing = autoId ? state.categories.find((c) => c.id === autoId) : null;

    const payload = {
      id: existing ? existing.id : undefined,
      title: existing ? existing.title : 'Início',
      subtitle: existing ? existing.subtitle : 'página inicial',
      icon: existing && existing.icon ? existing.icon : HOME_ICON,
      color: existing ? existing.color : '',
      kind: 'leaf',
      parentId: existing ? existing.parentId : null,
      type: isLink ? 'link' : 'html',
      mode: 'app'
    };

    if (isLink) {
      const url = el.homeLink.value.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) return toast('Usa um URL completo, começando por http:// ou https://.', 'err');
      payload.value = url;
    } else {
      if (!state.homePicked) return toast('Escolhe primeiro um ficheiro .html.', 'err');
      payload.value = state.homePicked;
    }

    el.homeSave.disabled = true;
    const res = await api.saveCategory(payload);
    el.homeSave.disabled = false;
    if (!res.ok) return toast(res.error || 'Não foi possível guardar o início.', 'err');
    state.categories = res.data.categories;
    home = { id: res.data.category.id, autoId: res.data.category.id };
  }

  const saved = await api.saveSettings({ home });
  if (!saved.ok) return toast(saved.error || 'Não foi possível guardar o início.', 'err');
  state.settings = saved.data.settings;
  renderSidebar();
  renderManage();
  toast(kind === 'none' ? 'Sem página inicial fixa.' : 'A app passa a abrir em "' + (homeTarget() ? homeTarget().title : '') + '".', 'ok');
}

/* ═══════════════════ arranque ═══════════════════ */

async function init() {
  if (!api) {
    document.body.textContent = 'Falha ao ligar ao processo principal (preload). Reinicia a aplicação.';
    return;
  }

  bindUi();

  if (typeof api.getSettings === 'function') {
    const res = await api.getSettings();
    if (res && res.ok && res.data && res.data.settings) state.settings = res.data.settings;
  }
  applyTheme(state.settings.theme || 'mist');

  api.onMenuAction((action) => {
    const current = state.categories.find((c) => c.id === state.currentId) || null;
    if (typeof action === 'string' && action.startsWith('show:')) {
      const category = state.categories[Number(action.slice(5)) - 1];
      if (category) show(category.id);
      return;
    }
    if (action === 'palette') return openPalette();
    if (action === 'new') return openForm(null);
    if (action === 'edit') {
      if (current) return openForm(current);
      return toast('Nenhuma categoria selecionada.', 'err');
    }
    if (action === 'delete') {
      if (current) return askDelete(current);
      return toast('Nenhuma categoria selecionada.', 'err');
    }
  });

  await reloadCategories({ useHome: true });
}

init();
