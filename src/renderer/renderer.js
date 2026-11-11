'use strict';

/* ══════════════════════════════════════════════════════════════
   MIST // Toolkit — renderer
   A sidebar é gerada a partir de categories.json (IPC).
   Cada categoria HTML corre isolada num <iframe srcdoc>, cada
   categoria Link corre isolada num <webview> próprio.
   ══════════════════════════════════════════════════════════════ */

/* ── SHIM de clipboard (o mesmo do original, injetado em cada iframe) ── */
function clipboardShim() {
  function legacy(t) {
    var a = document.createElement('textarea');
    a.value = t;
    a.setAttribute('readonly', '');
    a.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
    document.body.appendChild(a);
    a.focus();
    a.select();
    try { a.setSelectionRange(0, t.length); } catch (e) {}
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    a.remove();
    return ok;
  }
  var nc = navigator.clipboard;
  var orig = nc && nc.writeText ? nc.writeText.bind(nc) : null;
  var rd = nc && nc.readText ? nc.readText.bind(nc) : function () { return Promise.reject(new Error('no read')); };
  function wt(t) {
    t = String(t);
    return new Promise(function (res, rej) {
      if (legacy(t)) return res();
      if (orig) return orig(t).then(res, rej);
      rej(new Error('copy failed'));
    });
  }
  try {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: wt, readText: rd }, configurable: true });
  } catch (e) {}
}

const SHIM = '<scr' + 'ipt>(' + clipboardShim.toString() + ')();</scr' + 'ipt>';

function withShim(html) {
  const source = String(html || '');
  if (/<head[^>]*>/i.test(source)) return source.replace(/<head[^>]*>/i, (match) => match + SHIM);
  return SHIM + source;
}

/* ── estado ── */
const state = {
  categories: [],
  currentId: null,
  views: new Map(),
  editingId: null,
  type: 'html',
  src: 'paste',
  pickedValue: '',
  dragId: null,
  pendingDelete: null
};

const el = {};
['nav', 'main', 'foot', 'empty', 'emptyAdd', 'addBtn', 'overlay', 'modalTitle', 'modalClose',
 'modalCancel', 'modalSave', 'fTitle', 'fSub', 'fIcon', 'typeSeg', 'srcSeg', 'htmlFields',
 'pasteWrap', 'fileWrap', 'fHtml', 'fPath', 'fPick', 'linkFields', 'fUrl', 'fErr',
 'confirmOverlay', 'confirmText', 'confirmClose', 'confirmCancel', 'confirmOk', 'toasts']
  .forEach((id) => { el[id] = document.getElementById(id); });

const api = window.mist;
const PENCIL = '<svg viewBox="0 0 24 24"><path d="m4 20 4-1 10-10a2 2 0 0 0-3-3L5 16l-1 4z"/><path d="m14 6 3 3"/></svg>';
const TRASH = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>';

/* ═══════════════════ sidebar ═══════════════════ */

function renderSidebar() {
  el.nav.textContent = '';

  state.categories.forEach((cat, index) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    slot.draggable = true;
    slot.dataset.id = cat.id;

    const item = document.createElement('div');
    item.className = 'item';
    item.dataset.id = cat.id;
    item.tabIndex = 0;
    item.setAttribute('role', 'button');
    item.title = cat.title + (index < 9 ? ' (Alt+' + (index + 1) + ')' : '');

    const ico = document.createElement('span');
    ico.className = 'ico';
    ico.innerHTML = cat.icon || '';

    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.appendChild(document.createTextNode(cat.title));
    if (cat.subtitle) {
      const small = document.createElement('small');
      small.textContent = cat.subtitle;
      lbl.appendChild(small);
    }

    item.append(ico, lbl);
    item.addEventListener('click', () => show(cat.id));
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        show(cat.id);
      }
    });

    const acts = document.createElement('span');
    acts.className = 'acts';

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'mini';
    edit.dataset.act = 'edit';
    edit.title = 'Editar categoria';
    edit.setAttribute('aria-label', 'Editar ' + cat.title);
    edit.innerHTML = PENCIL;
    edit.addEventListener('click', (event) => {
      event.stopPropagation();
      openForm(cat);
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini danger';
    del.dataset.act = 'delete';
    del.title = 'Eliminar categoria';
    del.setAttribute('aria-label', 'Eliminar ' + cat.title);
    del.innerHTML = TRASH;
    del.addEventListener('click', (event) => {
      event.stopPropagation();
      askDelete(cat);
    });

    acts.append(edit, del);
    slot.append(item, acts);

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
      const rect = slot.getBoundingClientRect();
      const before = event.clientY - rect.top < rect.height / 2;
      clearDropMarks();
      slot.classList.add(before ? 'drop-before' : 'drop-after');
    });
    slot.addEventListener('dragleave', () => {
      slot.classList.remove('drop-before', 'drop-after');
    });
    slot.addEventListener('drop', (event) => {
      if (!state.dragId) return;
      event.preventDefault();
      const rect = slot.getBoundingClientRect();
      const before = event.clientY - rect.top < rect.height / 2;
      clearDropMarks();
      applyDrop(cat.id, before);
    });

    el.nav.appendChild(slot);
  });

  updateActive();
}

function clearDropMarks() {
  el.nav.querySelectorAll('.drop-before, .drop-after')
    .forEach((node) => node.classList.remove('drop-before', 'drop-after'));
}

async function applyDrop(targetId, before) {
  const dragId = state.dragId;
  if (!dragId || dragId === targetId) return;

  const ids = state.categories.map((c) => c.id).filter((id) => id !== dragId);
  let index = ids.indexOf(targetId);
  if (index < 0) return;
  if (!before) index += 1;
  ids.splice(index, 0, dragId);

  const res = await api.reorderCategories(ids);
  if (!res.ok) {
    toast(res.error || 'Não foi possível gravar a nova ordem.', 'err');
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
  const total = state.categories.length;
  el.foot.textContent = total ? 'ALT+1 … ALT+' + Math.min(total, 9) : 'SEM CATEGORIAS';
  el.empty.hidden = total > 0 || state.currentId !== null;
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
  } else {
    const res = await api.readHtml(category.id);
    if (!res.ok) {
      viewError(section, category, res.error);
      el.main.appendChild(section);
      return entry;
    }
    const iframe = document.createElement('iframe');
    iframe.setAttribute('title', category.title);
    iframe.setAttribute('allow', 'clipboard-write; clipboard-read; downloads');
    iframe.srcdoc = withShim(res.data.html);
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
  const category = state.categories.find((c) => c.id === id) || state.categories[0];
  if (!category) {
    state.currentId = null;
    updateActive();
    return;
  }

  const entry = await ensureView(category);
  state.currentId = category.id;

  state.views.forEach((value, key) => {
    value.section.classList.toggle('on', key === category.id);
  });
  updateActive();

  try {
    localStorage.setItem('mist-kit-tab', category.id);
    history.replaceState(null, '', '#' + category.id);
  } catch (e) {}

  setTimeout(() => {
    try { entry.node.focus(); } catch (e) {}
  }, 60);
}

/* ═══════════════════ carregamento ═══════════════════ */

async function reloadCategories({ remember = true } = {}) {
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
  if (remember && state.currentId) target = state.categories.find((c) => c.id === state.currentId);
  if (!target) {
    let stored = null;
    try { stored = localStorage.getItem('mist-kit-tab'); } catch (e) {}
    target = state.categories.find((c) => c.id === stored) || state.categories[0];
  }
  await show(target.id);
}

/* ═══════════════════ formulário ═══════════════════ */

function setType(type) {
  state.type = type === 'link' ? 'link' : 'html';
  el.typeSeg.querySelectorAll('.seg-b').forEach((btn) => {
    const on = btn.dataset.type === state.type;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  });
  el.htmlFields.hidden = state.type !== 'html';
  el.linkFields.hidden = state.type !== 'link';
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

  el.modalTitle.textContent = category ? 'Editar categoria' : 'Nova categoria';
  el.fTitle.value = category ? category.title : '';
  el.fSub.value = category ? category.subtitle : '';
  el.fIcon.value = category ? category.icon : '';
  el.fHtml.value = '';
  el.fUrl.value = category && category.type === 'link' ? category.value : '';
  el.fPath.value = state.pickedValue || '';
  el.modalSave.textContent = category ? 'Guardar alterações' : 'Criar categoria';

  setType(category ? category.type : 'html');
  setSrc(category && category.type === 'html' ? 'file' : 'paste');
  clearErr();

  el.overlay.hidden = false;
  el.fTitle.focus();
  el.fTitle.select();
}

function closeForm() {
  el.overlay.hidden = true;
  state.editingId = null;
  clearErr();
}

async function saveForm() {
  clearErr();

  const title = el.fTitle.value.trim();
  if (!title) return showErr('O título é obrigatório.');

  const payload = {
    id: state.editingId || undefined,
    title,
    subtitle: el.fSub.value.trim(),
    icon: el.fIcon.value.trim(),
    type: state.type
  };

  if (state.type === 'link') {
    const url = el.fUrl.value.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) return showErr('Usa um URL completo, começando por http:// ou https://.');
    payload.value = url;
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
  closeForm();
  invalidateView(saved.id);
  renderSidebar();
  await show(saved.id);
  toast(wasNew ? 'Categoria "' + saved.title + '" criada.' : 'Categoria "' + saved.title + '" atualizada.', 'ok');
}

/* ═══════════════════ eliminar ═══════════════════ */

function askDelete(category) {
  state.pendingDelete = category;
  el.confirmText.textContent = category.type === 'html'
    ? 'Eliminar "' + category.title + '" e o ficheiro HTML associado? Esta ação não pode ser anulada.'
    : 'Eliminar "' + category.title + '"? Esta ação não pode ser anulada.';
  el.confirmOverlay.hidden = false;
  el.confirmOk.focus();
}

function closeConfirm() {
  el.confirmOverlay.hidden = true;
  state.pendingDelete = null;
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

function toast(message, kind) {
  const node = document.createElement('div');
  node.className = 'toast ' + (kind === 'err' ? 'err' : 'ok');
  node.textContent = message;
  el.toasts.appendChild(node);
  setTimeout(() => {
    node.classList.add('out');
    setTimeout(() => node.remove(), 260);
  }, 3200);
}

/* ═══════════════════ eventos ═══════════════════ */

function bindUi() {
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

  el.fPick.addEventListener('click', async () => {
    const res = await api.pickHtmlFile();
    if (!res.ok) return showErr(res.error || 'Não foi possível abrir o explorador.');
    if (res.data.canceled) return;
    state.pickedValue = res.data.value;
    el.fPath.value = res.data.value;
    if (!el.fTitle.value.trim()) el.fTitle.value = res.data.name.replace(/\.html?$/i, '');
    clearErr();
  });

  el.fTitle.addEventListener('input', clearErr);

  el.overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.target === el.fTitle || event.target === el.fSub || event.target === el.fUrl)) {
      event.preventDefault();
      saveForm();
    }
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!el.confirmOverlay.hidden) return closeConfirm();
      if (!el.overlay.hidden) return closeForm();
    }
    if (event.altKey && /^[1-9]$/.test(event.key)) {
      const category = state.categories[Number(event.key) - 1];
      if (category) {
        event.preventDefault();
        show(category.id);
      }
    }
  });
}

/* ═══════════════════ arranque ═══════════════════ */

async function init() {
  if (!api) {
    document.body.textContent = 'Falha ao ligar ao processo principal (preload). Reinicia a aplicação.';
    return;
  }

  bindUi();

  api.onMenuAction((action) => {
    const current = state.categories.find((c) => c.id === state.currentId) || null;
    if (typeof action === 'string' && action.startsWith('show:')) {
      const category = state.categories[Number(action.slice(5)) - 1];
      if (category) show(category.id);
      return;
    }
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

  await reloadCategories();
}

init();
