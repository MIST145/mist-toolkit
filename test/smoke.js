'use strict';

/**
 * Smoke test (não faz parte do build):
 *   xvfb-run -a npx electron test/smoke.js
 *
 * Arranca o renderer num userData temporário, verifica a sidebar, cria uma
 * categoria HTML colada, confirma o ficheiro em html/ e elimina-a.
 */

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

// downloads automáticos (sem diálogo) para um destino temporário
process.env.MIST_DOWNLOAD_AUTOSAVE = '1';

const store = require('../src/main/categories-store');
const { registerIpcHandlers } = require('../src/main/ipc-handlers');
const { buildMenu } = require('../src/main/menu');
const { attachShortcuts } = require('../src/main/shortcuts');
const { attachDownloads } = require('../src/main/downloads');
const { registerScheme, attachCategoryProtocol } = require('../src/main/category-protocol');

// tem de acontecer antes de app.whenReady()
registerScheme();

app.commandLine.appendSwitch('no-sandbox');
const tmpUserData = path.join(os.tmpdir(), 'mist-smoke-' + Date.now());
app.setPath('userData', tmpUserData);
app.setPath('downloads', path.join(tmpUserData, 'downloads'));
fs.mkdirSync(path.join(tmpUserData, 'downloads'), { recursive: true });

const log = (...args) => console.log('•', ...args);
let failures = 0;
function check(label, condition, extra) {
  if (condition) {
    log('PASS —', label);
  } else {
    failures += 1;
    console.log('✖ FAIL —', label, extra === undefined ? '' : JSON.stringify(extra));
  }
}

app.whenReady().then(async () => {
  await store.init();
  attachCategoryProtocol(store);

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true
    }
  });

  win.webContents.on('console-message', (_event, _level, message) => {
    console.log('[renderer]', message);
  });

  registerIpcHandlers(() => win);
  buildMenu(() => win);
  attachShortcuts(win);
  attachDownloads(() => win);

  const appFrames = () => win.webContents.mainFrame.framesInSubtree.filter((f) => f.url.startsWith('mist-app://category/'));
  const frameFor = (categoryId) => appFrames().find((f) => f.url.includes('/' + categoryId + '/')) || null;

  await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const boot = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.listCategories();
    return {
      api: Object.keys(window.mist),
      ok: res.ok,
      count: res.data.categories.length,
      titles: res.data.categories.map(c => c.title),
      slots: document.querySelectorAll('.slot').length,
      views: document.querySelectorAll('.view').length,
      iframes: document.querySelectorAll('.view iframe').length,
      active: (document.querySelector('.item.on') || {}).textContent,
      foot: document.getElementById('foot').textContent,
      framesRendered: [...document.querySelectorAll('.view iframe')].length
    };
  })()`);

  check('preload expõe a API', Array.isArray(boot.api) && boot.api.includes('saveCategory'), boot.api);
  check('5 categorias semeadas', boot.count === 5, boot.count);
  check('5 slots na sidebar', boot.slots === 5, boot.slots);
  check('vista ativa com iframe', boot.iframes === 1, boot.iframes);
  check('rodapé Alt+5', boot.foot.includes('ALT+5'), boot.foot);

  // criar categoria HTML colada (fluxo completo IPC → disco)
  const created = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.saveCategory({
      title: 'Smoke Tool',
      subtitle: 'teste automático',
      type: 'html',
      html: '<!DOCTYPE html><html><head></head><body><h1 id="x">ok</h1></body></html>'
    });
    return { ok: res.ok, error: res.error || null, count: res.ok ? res.data.categories.length : 0, id: res.ok ? res.data.category.id : null, value: res.ok ? res.data.category.value : null };
  })()`);

  check('categoria HTML criada via IPC', created.ok && created.count === 6, created);
  if (created.ok) {
    const file = path.join(tmpUserData, created.value.replace(/^html\//, 'html/'));
    check('ficheiro .html escrito em userData/html', fs.existsSync(file), file);
    const html = await win.webContents.executeJavaScript(`window.mist.readHtml(${JSON.stringify(created.id)})`);
    check('fs:read-html devolve o conteúdo', html.ok && html.data.html.includes('<h1 id="x">'), html.ok);

    const reordered = await win.webContents.executeJavaScript(`(async () => {
      const res = await window.mist.listCategories();
      const ids = res.data.categories.map(c => c.id);
      ids.unshift(ids.pop());
      const out = await window.mist.reorderCategories(ids);
      return { ok: out.ok, first: out.ok ? out.data.categories[0].id : null, expected: ids[0] };
    })()`);
    check('reorder persiste a nova ordem', reordered.ok && reordered.first === reordered.expected, reordered);

    const removed = await win.webContents.executeJavaScript(`(async () => {
      const res = await window.mist.deleteCategory(${JSON.stringify(created.id)});
      return { ok: res.ok, count: res.ok ? res.data.categories.length : -1 };
    })()`);
    check('categoria eliminada', removed.ok && removed.count === 5, removed);
    check('ficheiro associado removido', !fs.existsSync(file), file);

    const link = await win.webContents.executeJavaScript(`(async () => {
      const bad = await window.mist.saveCategory({ title: 'Link', type: 'link', value: 'javascript:alert(1)' });
      const good = await window.mist.saveCategory({ title: 'Link', type: 'link', value: 'https://example.com' });
      let cleaned = { ok: false };
      if (good.ok) cleaned = await window.mist.deleteCategory(good.data.category.id);
      return { badOk: bad.ok, badError: bad.error || null, goodOk: good.ok, cleaned: cleaned.ok };
    })()`);
    check('URL não-http rejeitada', link.badOk === false && !!link.badError, link);
    check('URL https aceite e limpa', link.goodOk === true && link.cleaned === true, link);
  }

  /* ── UI: conteúdo do iframe, atalhos, menu nativo, fluxo de formulário ── */

  const innerFrame = appFrames().find((f) => f.url.includes('/scanner/')) || appFrames()[0];
  const inner = innerFrame
    ? await innerFrame.executeJavaScript(`({ title: document.title, dropZone: !!document.getElementById('dropZone'), scripts: document.scripts.length })`)
    : {};

  check('categoria é servida por mist-app://', appFrames().length >= 1, appFrames().map((f) => f.url));
  check('iframe do File Scanner carregou', inner.dropZone === true, inner);
  check('título interno correto', inner.title === 'MIST — File Scanner', inner.title);
  check('shim de clipboard injetado', (inner.scripts || 0) >= 2, inner.scripts);

  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: '2', modifiers: ['alt'] });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: '2', modifiers: ['alt'] });
  await new Promise((r) => setTimeout(r, 700));
  const altKey = await win.webContents.executeJavaScript(`(() => {
    const active = document.querySelector('.item.on');
    return { active: active ? active.textContent : null };
  })()`);
  const converterFrame = appFrames().find((f) => f.url.includes('/converter/'));
  const converterTitle = converterFrame ? await converterFrame.executeJavaScript('document.title') : null;
  check('Alt+2 muda de categoria',
    /List Converter/.test(altKey.active || '') && /converter/i.test(converterTitle || ''),
    { ...altKey, converterTitle });

  win.webContents.send('menu:category', 'new');
  await new Promise((r) => setTimeout(r, 400));
  const menuModal = await win.webContents.executeJavaScript(`({
    open: !document.getElementById('overlay').hidden,
    title: document.getElementById('modalTitle').textContent
  })`);
  check('menu nativo abre o mesmo formulário', menuModal.open && menuModal.title === 'Nova categoria', menuModal);

  const linkForm = await win.webContents.executeJavaScript(`(async () => {
    document.getElementById('fTitle').value = 'Exemplo Web';
    document.getElementById('fSub').value = 'link de teste';
    document.querySelector('#typeSeg .seg-b[data-type="link"]').click();
    document.querySelector('#typeSeg .seg-b[data-type="link"]').click();
    document.getElementById('fUrl').value = 'https://example.com';
    document.getElementById('modalSave').click();
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 4000));

  const linkView = await win.webContents.executeJavaScript(`(() => {
    const wv = document.querySelector('.view.on webview');
    const view = document.querySelector('.view.on');
    const slots = [...document.querySelectorAll('.item')].map(i => i.textContent);
    const viewH = Math.round(view.getBoundingClientRect().height);
    let guestH = null;
    try {
      const inner = wv && wv.shadowRoot && wv.shadowRoot.querySelector('iframe');
      guestH = inner ? Math.round(inner.getBoundingClientRect().height) : null;
    } catch (e) { guestH = 'err:' + e.message; }
    return {
      slots: slots.length,
      hasWebview: !!wv,
      url: wv ? wv.getURL() : null,
      visible: wv ? getComputedStyle(wv).display : null,
      hostH: wv ? Math.round(wv.getBoundingClientRect().height) : null,
      viewH: viewH,
      guestH: guestH,
      activeLabel: (document.querySelector('.item.on') || {}).textContent || null
    };
  })()`);
  check('formulário criou categoria Link', linkView.slots === 6 && linkView.hasWebview, linkView);
  check('webview abriu dentro da app', /example\.com/.test(linkView.url || ''), linkView.url);
  check('webview visível na vista ativa', linkView.visible === 'flex', linkView.visible);
  check('host do webview ocupa a janela', linkView.hostH === linkView.viewH, [linkView.hostH, linkView.viewH]);
  check('guest do webview ocupa a altura toda (>90%)',
    typeof linkView.guestH === 'number' && linkView.guestH / linkView.viewH > 0.9,
    [linkView.guestH, linkView.viewH]);

  const cleaned = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.listCategories();
    const cat = res.data.categories.find(c => c.title === 'Exemplo Web');
    if (!cat) return { ok: false };
    const del = await window.mist.deleteCategory(cat.id);
    return { ok: del.ok };
  })()`);
  check('categoria Link de teste removida', cleaned.ok === true, cleaned);

  /* ── seletor de ícone + color picker ── */

  const picker = await win.webContents.executeJavaScript(`(async () => {
    document.getElementById('addBtn').click();
    document.getElementById('fTitle').value = 'Com Ícone';
    document.getElementById('fSub').value = 'teste do seletor';
    document.querySelector('#typeSeg .seg-b[data-type="link"]').click();
    document.querySelector('#typeSeg .seg-b[data-type="link"]').click();
    document.getElementById('fUrl').value = 'https://example.org';
    document.getElementById('iconToggle').click();
    const panelOpen = !document.getElementById('iconPanel').hidden;
    const grid = document.querySelectorAll('#iconGrid button[data-id]').length;

    const search = document.getElementById('iconSearch');
    search.value = 'trad';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const hits = [...document.querySelectorAll('#iconGrid button[data-id]')].map(b => b.dataset.id);

    document.querySelector('#iconGrid button[data-id="translate"]').click();
    const hex = document.getElementById('fColorHex');
    hex.value = '#ff5c00';
    hex.dispatchEvent(new Event('input', { bubbles: true }));
    const previewColor = getComputedStyle(document.getElementById('iconPreview')).color;
    const iconName = document.getElementById('iconName').textContent;

    document.getElementById('modalSave').click();
    await new Promise((r) => setTimeout(r, 900));

    const slots = [...document.querySelectorAll('.slot')];
    const last = slots[slots.length - 1];
    const svg = last.querySelector('.ico svg');
    const res = await window.mist.listCategories();
    const cat = res.data.categories.find((c) => c.title === 'Com Ícone');

    return {
      panelOpen, grid, hits, previewColor, iconName,
      slots: slots.length,
      stroke: getComputedStyle(svg).stroke,
      storedColor: cat ? cat.color : null,
      storedIcon: cat ? cat.icon.slice(0, 4) : null,
      id: cat ? cat.id : null
    };
  })()`);

  check('painel de ícones abre', picker.panelOpen === true, picker.panelOpen);
  check('grelha tem >= 30 ícones de exemplo', picker.grid >= 30, picker.grid);
  check('pesquisa de ícones filtra', picker.hits.length === 1 && picker.hits[0] === 'translate', picker.hits);
  check('ícone escolhido fica em pré-visualização', picker.iconName === 'Tradutor', picker.iconName);
  check('color picker atualiza a pré-visualização', picker.previewColor === 'rgb(255, 92, 0)', picker.previewColor);
  check('cor é gravada com a categoria', picker.storedColor === '#ff5c00', picker.storedColor);
  check('cor aparece no ícone da sidebar', picker.stroke === 'rgb(255, 92, 0)', picker.stroke);

  if (picker.id) {
    await win.webContents.executeJavaScript(`window.mist.deleteCategory(${JSON.stringify(picker.id)})`);
  }

  /* ── downloads a partir de uma ferramenta HTML ── */

  const downloadPage = `<!DOCTYPE html><html><head><title>DL</title></head><body>
<button id="go">gerar lista</button>
<script>
  document.getElementById('go').addEventListener('click', function () {
    var a = document.createElement('a');
    a.download = 'lista.txt';
    var t = ['alpha', 'bravo'].join(String.fromCharCode(10));
    a.href = URL.createObjectURL(new Blob([t], { type: 'text/plain' }));
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
</script></body></html>`;

  const dl = await win.webContents.executeJavaScript(`(async () => {
    document.getElementById('addBtn').click();
    document.getElementById('fTitle').value = 'Gerador DL';
    document.querySelector('#srcSeg .seg-b[data-src="paste"]').click();
    document.getElementById('fHtml').value = ${JSON.stringify(downloadPage)};
    document.getElementById('modalSave').click();
    await new Promise((r) => setTimeout(r, 1200));
    const res = await window.mist.listCategories();
    const cat = res.data.categories.find((c) => c.title === 'Gerador DL');
    return { id: cat ? cat.id : null, slots: document.querySelectorAll('.slot').length };
  })()`);

  const dlFrame = dl.id ? frameFor(dl.id) : null;
  const dlClicked = dlFrame ? await dlFrame.executeJavaScript(`(() => { const b = document.getElementById('go'); if (b) b.click(); return !!b; })()`) : false;
  await new Promise((r) => setTimeout(r, 2000));

  const dlFile = path.join(tmpUserData, 'downloads', 'lista.txt');
  check('ferramenta dispara o download', dlClicked === true, { dlClicked, frame: dlFrame && dlFrame.url });
  check('ficheiro aparece no destino', fs.existsSync(dlFile), dlFile);
  if (fs.existsSync(dlFile)) {
    check('conteúdo do download correto', fs.readFileSync(dlFile, 'utf8').includes('alpha'), fs.readFileSync(dlFile, 'utf8').trim());
  }

  if (dlFrame) await dlFrame.executeJavaScript(`(() => { const b = document.getElementById('go'); if (b) b.click(); return true; })()`);
  await new Promise((r) => setTimeout(r, 1800));
  check('segundo download não sobrescreve o primeiro',
    fs.existsSync(path.join(tmpUserData, 'downloads', 'lista (1).txt')),
    fs.readdirSync(path.join(tmpUserData, 'downloads')));

  if (dl.id) {
    await win.webContents.executeJavaScript(`window.mist.deleteCategory(${JSON.stringify(dl.id)})`);
  }

  /* ── protocolo mist-app://: caminhos relativos e isolamento ── */

  const htmlDir = path.join(tmpUserData, 'html');
  fs.writeFileSync(path.join(htmlDir, 'rel-tool.css'), 'body{background:rgb(1, 2, 3)}');
  fs.mkdirSync(path.join(htmlDir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(htmlDir, 'img', 'logo.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#0f0"/></svg>');
  fs.writeFileSync(path.join(htmlDir, 'rel-tool.js'), 'window.__relJsRan = true;');
  fs.writeFileSync(path.join(htmlDir, 'rel-tool.html'), `<!DOCTYPE html>
<html><head><title>Relativos</title><link rel="stylesheet" href="./rel-tool.css"></head>
<body><h1 id="t">relativos</h1><img id="logo" src="./img/logo.svg"><script src="./rel-tool.js"></script></body></html>`);

  const rel = await store.save({ title: 'Relativos', type: 'html', value: 'html/rel-tool.html' });
  const relId = rel.category.id;

  win.reload();
  await new Promise((r) => setTimeout(r, 2000));

  // a vista tem de estar na categoria nova para o iframe existir
  const relOpened = await win.webContents.executeJavaScript(`(() => {
    const slot = [...document.querySelectorAll('.slot')].find((s) => s.dataset.id === ${JSON.stringify(relId)});
    if (slot) slot.querySelector('.item').click();
    return !!slot;
  })()`);
  await new Promise((r) => setTimeout(r, 1500));
  check('categoria "Relativos" está na sidebar depois do reload', relOpened === true, relOpened);

  const relFrame = frameFor(relId);
  const relChecks = relFrame
    ? await relFrame.executeJavaScript(`({
        bg: getComputedStyle(document.body).backgroundColor,
        imgWidth: (document.getElementById('logo') || {}).naturalWidth || 0,
        jsRan: window.__relJsRan === true,
        parentMist: (() => { try { return typeof parent.mist; } catch (e) { return 'blocked:' + e.name; } })()
      })`)
    : {};

  check('CSS ao lado do html carrega (caminhos relativos)', relChecks.bg === 'rgb(1, 2, 3)', relChecks.bg);
  check('imagem em subpasta carrega', relChecks.imgWidth === 10, relChecks.imgWidth);
  check('script relativo corre', relChecks.jsRan === true, relChecks.jsRan);
  check('categoria não alcança o shell (cross-origin)',
    typeof relChecks.parentMist === 'string' && relChecks.parentMist.startsWith('blocked'),
    relChecks.parentMist);

  /* ── importar .html de fora para a biblioteca ── */

  const outsidePath = path.join(os.tmpdir(), 'mist-fora-' + Date.now() + '.html');
  fs.writeFileSync(outsidePath, '<!DOCTYPE html><html><head><title>Fora</title></head><body>fora</body></html>');
  const imported = await store.importHtmlFile(outsidePath);
  check('importa .html de qualquer pasta', imported.copied === true && imported.value.startsWith('html/'), imported);
  check('cópia existe na pasta html/', fs.existsSync(path.join(htmlDir, path.basename(imported.value))), imported.name);

  const dropped = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.importDroppedFiles([
      { name: 'Nova_Ferramenta.html', content: '<!DOCTYPE html><html><head><title>Nova</title></head><body>nova</body></html>' }
    ]);
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, title: res.data.created[0].title, id: res.data.created[0].id };
  })()`);
  check('drop de .html cria categoria', dropped.ok === true && dropped.title === 'Nova Ferramenta', dropped);

  /* ── substituir o HTML de uma categoria existente ── */

  fs.writeFileSync(path.join(htmlDir, 'rel-tool-2.html'),
    '<!DOCTYPE html><html><head><title>Relativos 2</title></head><body>v2</body></html>');
  const replaced = await store.save({ id: relId, title: 'Relativos', type: 'html', value: 'html/rel-tool-2.html' });
  check('substituir HTML aponta para o ficheiro novo', replaced.category.value === 'html/rel-tool-2.html', replaced.category.value);
  check('HTML antigo é removido do disco', !fs.existsSync(path.join(htmlDir, 'rel-tool.html')), 'rel-tool.html');

  /* ── Ctrl+K ── */

  const palette = await win.webContents.executeJavaScript(`(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    const open = !document.getElementById('paletteOverlay').hidden;
    const input = document.getElementById('paletteInput');
    input.value = 'converter';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 120));
    const items = [...document.querySelectorAll('#paletteList .palette-item')].map((b) => b.textContent.trim());
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 700));
    return {
      open,
      items,
      active: (document.querySelector('.item.on') || {}).textContent || null,
      closed: document.getElementById('paletteOverlay').hidden
    };
  })()`);
  check('Ctrl+K abre a paleta', palette.open === true && palette.items.length === 1, palette.items);
  check('Enter na paleta abre a categoria', /List Converter/.test(palette.active || '') && palette.closed === true, palette.active);

  /* ── backup do categories.json ── */

  const storeFile = path.join(tmpUserData, 'categories.json');
  const beforeCorrupt = store.list().length;
  fs.writeFileSync(storeFile, '{ isto nao e json');
  const recovered = await store.init();
  const notice = store.getRecoveryNotice();
  check('backup recupera categories.json inválido', recovered.length === beforeCorrupt && notice.length > 0,
    { recuperadas: recovered.length, antes: beforeCorrupt, aviso: notice.slice(0, 50) });
  check('ficheiro corrompido fica guardado',
    fs.readdirSync(tmpUserData).some((f) => f.includes('.corrupt-')),
    fs.readdirSync(tmpUserData).filter((f) => f.includes('corrupt')));

  /* ── grupos expansíveis com subcategorias ── */

  const groupRun = await win.webContents.executeJavaScript(`(async () => {
    // criar grupo pelo formulário (terceira opção do tipo)
    document.getElementById('addBtn').click();
    document.getElementById('fTitle').value = 'ADM';
    document.querySelector('#typeSeg .seg-b[data-type="group"]').click();
    document.getElementById('modalSave').click();
    await new Promise((r) => setTimeout(r, 900));
    const afterGroup = await window.mist.listCategories();
    const group = afterGroup.data.categories.find((c) => c.title === 'ADM');
    return { created: !!group, kind: group && group.kind, id: group && group.id, count: afterGroup.data.categories.length };
  })()`);
  check('grupo criado pelo formulário', groupRun.created && groupRun.kind === 'group', groupRun);

  // mover uma folha existente para dentro do grupo
  const moveRun = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.listCategories();
    const leaf = res.data.categories.find((c) => c.title === 'List Converter');
    const moved = await window.mist.moveCategory({ id: leaf.id, parentId: ${JSON.stringify('__G__')}, beforeId: null });
    if (!moved.ok) return { ok: false, error: moved.error };
    const after = moved.data.categories.find((c) => c.id === leaf.id);
    return { ok: true, parentId: after.parentId, leafId: leaf.id };
  })()`.replace('__G__', groupRun.id));
  check('categoria entra no grupo', moveRun.ok && moveRun.parentId === groupRun.id, moveRun);

  // o movimento foi feito por IPC direto: recarregar para o renderer reler a árvore
  win.reload();
  await new Promise((r) => setTimeout(r, 2000));

  // a sidebar desenha a hierarquia e a indentação
  const tree = await win.webContents.executeJavaScript(`(() => {
    const groupSlot = document.querySelector('.slot[data-kind="group"]');
    const childSlot = groupSlot && groupSlot.nextElementSibling;
    const groupItem = groupSlot && groupSlot.querySelector('.item');
    return {
      hasGroup: !!groupSlot,
      hasChevron: !!(groupItem && groupItem.querySelector('.chev')),
      expanded: groupItem ? groupItem.getAttribute('aria-expanded') : null,
      childOfGroup: childSlot ? (childSlot.dataset.kind === 'slot' ? null : childSlot.dataset.kind) : null,
      childDepth: childSlot ? getComputedStyle(childSlot).getPropertyValue('--depth').trim() : null
    };
  })()`);
  check('sidebar mostra grupo com chevron', tree.hasGroup && tree.hasChevron && tree.expanded === 'true', tree);
  check('subcategoria fica indentada dentro do grupo', tree.childDepth === '1', tree);

  // fechar e abrir o grupo persiste
  const collapse = await win.webContents.executeJavaScript(`(async () => {
    const groupSlot = document.querySelector('.slot[data-kind="group"]');
    groupSlot.querySelector('.item').click();
    await new Promise((r) => setTimeout(r, 700));
    const afterClose = await window.mist.listCategories();
    const group = afterClose.data.categories.find((c) => c.kind === 'group');
    const visibleChildren = document.querySelectorAll('.slot[data-kind="leaf"]').length;
    const reopened = document.querySelector('.slot[data-kind="group"] .item');
    if (reopened) reopened.click();
    await new Promise((r) => setTimeout(r, 700));
    return { collapsed: group && group.collapsed, leavesWhenClosed: visibleChildren,
             leavesAfter: document.querySelectorAll('.slot[data-kind="leaf"]').length };
  })()`);
  check('fechar o grupo esconde as subcategorias', collapse.collapsed === true && collapse.leavesAfter > collapse.leavesWhenClosed, collapse);

  // recusar mover um grupo para dentro de si próprio
  const cycle = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.listCategories();
    const group = res.data.categories.find((c) => c.kind === 'group');
    const bad = await window.mist.moveCategory({ id: group.id, parentId: group.id, beforeId: null });
    return { ok: bad.ok, error: bad.error || null };
  })()`);
  check('grupo não pode ir para dentro de si próprio', cycle.ok === false && /próprio/i.test(cycle.error || ''), cycle);

  // eliminar o grupo apaga as categorias dentro dele
  const cascade = await win.webContents.executeJavaScript(`(async () => {
    const before = await window.mist.listCategories();
    const group = before.data.categories.find((c) => c.kind === 'group');
    const child = before.data.categories.find((c) => c.parentId === group.id);
    const del = await window.mist.deleteCategory(group.id);
    if (!del.ok) return { ok: false, error: del.error };
    const after = del.data.categories;
    return { ok: true, removed: del.data.removed, groupGone: !after.some((c) => c.id === group.id), childGone: !after.some((c) => c.id === child.id) };
  })()`);
  check('eliminar grupo apaga os filhos', cascade.ok && cascade.groupGone && cascade.childGone && cascade.removed >= 2, cascade);

  // migração de um categories.json antigo (v1, sem kind/parentId)
  const migration = await (async () => {
    const legacy = { version: 1, categories: [
      { id: 'old-a', title: 'Antiga A', subtitle: '', icon: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>', type: 'link', value: 'https://example.com' }
    ] };
    fs.writeFileSync(storeFile, JSON.stringify(legacy, null, 2), 'utf8');
    const loaded = await store.init();
    const node = loaded.find((c) => c.id === 'old-a');
    return { kind: node && node.kind, parentId: node && node.parentId, version: JSON.parse(fs.readFileSync(storeFile, 'utf8')).version };
  })();
  check('categories.json antigo migra para a árvore', migration.kind === 'leaf' && migration.parentId === null, migration);

  const storeJson = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  check('categories.json legível', Array.isArray(storeJson.categories) && storeJson.categories.length === store.list().length, storeJson.categories?.length);

  console.log('\n' + (failures === 0 ? '✔ SMOKE TEST OK' : `✖ ${failures} falha(s)`));
  app.exit(failures === 0 ? 0 : 1);
}).catch((err) => {
  console.error('Smoke test rebentou:', err);
  app.exit(1);
});
